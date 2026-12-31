// src/workspace-blogs.js — Multi-Tenant Dual-Blog Studio & Self-Serve Publishing Platform on openAW
// Supports:
//   1. Default Aitherium Dual-Blog (Engineering -> blog.aitherium.com, Journal -> blog + aitherium.substack.com)
//   2. Self-Serve Publications (`blog_sites`) for ANY openAW member or org Space:
//      - openaw_hosted: Free hosted Obsidian blog at https://www.openaw.org/b/<site> and /b/<site>/<post>
//      - external_website: Connect your own domain/site (JSON Feed 1.1, RSS 2.0, Markdown export, deploy webhook)
//      - hybrid: Hosted on openaw.org/b/<site> AND syndicated to your own website + Substack
//   3. Per-site Engineering & Journal RSS 2.0 feeds (paste Journal RSS into Substack -> Settings -> Import Posts)
//   4. 9 Streamable HTTP MCP tools (blog_list_sites, blog_create_site, blog_configure_site + 6 post tools)

const blogsTablesReady = new WeakSet();

export const BLOG_TRACKS = ["engineering", "journal"];
export const VALID_BLOG_STATUSES = new Set(["draft", "scheduled", "published", "archived"]);
export const VALID_SUBSTACK_MODES = new Set(["auto", "skip", "synced"]);
export const VALID_HOSTING_MODES = new Set(["openaw_hosted", "external_website", "hybrid"]);
export const VALID_SUBSTACK_TRACKS = new Set(["journal", "engineering", "both", "none"]);
export const ALLOWED_MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export const MAX_MEDIA_BYTES = 750 * 1024;
const MEDIA_EXT_BY_TYPE = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};

const DEFAULT_SITE_SLUG = "aitherium";
const RESERVED_SITE_SLUGS = new Set([
  "api", "rss", "sync", "sites", "new", "admin", "settings", "studio", "blogs", "b", "one", "mcp", "auth"
]);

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

  const cleanTags = (Array.isArray(tags) ? tags : [])
    .map((t) => String(t || "").trim().toLowerCase())
    .filter(Boolean);

  let engScore = 0;
  let journalScore = 0;
  for (const tag of cleanTags) {
    if (HARD_ENG_TAGS.has(tag)) engScore += 3;
    else if (ENG_TAGS.has(tag)) engScore += 2;
    if (JOURNAL_TAGS.has(tag)) journalScore += 2;
  }

  const lowerTitle = String(title || "").toLowerCase();
  for (const needle of ENG_TITLE_NEEDLES) {
    if (lowerTitle.includes(needle)) {
      engScore += 2;
      break;
    }
  }

  if (journalScore > engScore) return "journal";
  if (engScore > 0) return "engineering";
  if (journalScore > 0) return "journal";
  return "engineering";
}

function slugifyBlog(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96) || `post-${Date.now().toString(36)}`;
}

export function normalizeSiteSlug(raw) {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || DEFAULT_SITE_SLUG;
}

function storageSlug(siteSlug, postSlug) {
  return siteSlug === DEFAULT_SITE_SLUG ? postSlug : `${siteSlug}--${postSlug}`;
}

function displayPostSlug(row) {
  if (row && row.post_slug) return row.post_slug;
  const s = String((row && row.slug) || "");
  const site = String((row && row.site_slug) || DEFAULT_SITE_SLUG);
  if (site !== DEFAULT_SITE_SLUG && s.startsWith(`${site}--`)) {
    return s.slice(site.length + 2);
  }
  return s;
}

function normTitle(raw) {
  return String(raw || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function xmlEscape(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function htmlEscape(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

export function isSafePublicHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return "";
    if (u.username || u.password) return "";
    const host = (u.hostname || "").toLowerCase();
    if (!host || !host.includes(".")) return "";
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return "";
    // Block IPv6 literals and private/loopback/link-local IPv4 ranges
    if (host.startsWith("[") || host.includes(":")) return "";
    const ipMatch = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipMatch) {
      const a = Number(ipMatch[1]);
      const b = Number(ipMatch[2]);
      if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) {
        return "";
      }
    }
    return u.toString().slice(0, 500);
  } catch {
    return "";
  }
}

function sanitizeHttpsUrl(raw) {
  return isSafePublicHttpsUrl(raw);
}

function randomHex(byteLen = 16) {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function generateWebhookSecret() {
  return `whsec_${randomHex(24)}`;
}

export async function computeHmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(message || "")));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < u8.length; i += chunkSize) {
    const sub = u8.subarray(i, Math.min(i + chunkSize, u8.length));
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

function utf8ToBase64(str) {
  return bytesToBase64(new TextEncoder().encode(String(str || "")));
}

function base64ToBytes(rawB64) {
  let clean = String(rawB64 || "").trim();
  const dataUriMatch = /^data:[^;]+;base64,(.+)$/i.exec(clean);
  if (dataUriMatch) clean = dataUriMatch[1];
  clean = clean.replace(/\s+/g, "");
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 === 1) {
    throw new Error("invalid_base64");
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, cleanB64: clean };
}

export function sanitizeCustomDomain(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!s) return "";
  if (s.length > 120 || s.includes(":") || s.includes("@")) return "";
  if (s === "localhost" || s.endsWith(".local") || s.endsWith(".internal") || s.endsWith(".localhost")) return "";
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s)) return "";
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s)) return "";
  return s;
}

export function sanitizeEmail(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s || s.length > 254 || s.includes("..")) return "";
  const at = s.indexOf("@");
  if (at < 1 || at > 64 || at !== s.lastIndexOf("@")) return "";
  if (!/^[a-z0-9._%+-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(s)) {
    return "";
  }
  return s;
}

function sanitizeCoverImage(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^\/api\/blogs\/sites\/[a-z0-9-]+\/media\/[a-z0-9_-]+$/.test(s)) return s.slice(0, 300);
  return isSafePublicHttpsUrl(s);
}

function sanitizeMediaFilename(raw, contentType) {
  const ext = MEDIA_EXT_BY_TYPE[contentType] || "bin";
  const base = String(raw || "")
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  if (!base) return `upload.${ext}`;
  return base.includes(".") ? base : `${base}.${ext}`;
}

function csvCell(val) {
  let s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function substackArchiveFromUrl(substackUrl) {
  const clean = sanitizeHttpsUrl(substackUrl);
  if (!clean) return "";
  try {
    const u = new URL(clean);
    return `${u.origin}/api/v1/archive?sort=new&limit=20`;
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
    const author = extractXmlTag(chunk, "dc:creator") || "Author";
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

function defaultSubstackSyncFor(track, site) {
  const mode = (site && site.substack_track) || "journal";
  if (mode === "none") return "skip";
  if (mode === "both") return "auto";
  return track === mode ? "auto" : "skip";
}

function buildCanonicalPostUrl(site, postSlug, origin) {
  const baseOrigin = (origin || "https://www.openaw.org").replace(/\/+$/, "");
  if (site && site.hosting_mode !== "openaw_hosted" && site.website_url) {
    const base = site.website_url.replace(/\/+$/, "");
    if (base.endsWith("/blog")) return `${base}/${postSlug}`;
    return `${base}/blog/${postSlug}`;
  }
  const sSlug = (site && site.slug) || DEFAULT_SITE_SLUG;
  if (sSlug === DEFAULT_SITE_SLUG) return `${DEFAULT_BLOG_ORIGIN}/blog/${postSlug}`;
  return `${baseOrigin}/b/${encodeURIComponent(sSlug)}/${encodeURIComponent(postSlug)}`;
}

export async function ensureBlogsTables(env) {
  if (!env || !env.DB || blogsTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS blog_sites (
      slug TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL DEFAULT 'system',
      owner_login TEXT NOT NULL DEFAULT 'david',
      project_slug TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      hosting_mode TEXT NOT NULL DEFAULT 'openaw_hosted',
      website_url TEXT NOT NULL DEFAULT '',
      import_rss_url TEXT NOT NULL DEFAULT '',
      substack_url TEXT NOT NULL DEFAULT '',
      substack_track TEXT NOT NULL DEFAULT 'journal',
      eng_label TEXT NOT NULL DEFAULT 'Engineering',
      journal_label TEXT NOT NULL DEFAULT 'Journal',
      publish_webhook_url TEXT NOT NULL DEFAULT '',
      github_repo TEXT NOT NULL DEFAULT '',
      webhook_secret TEXT NOT NULL DEFAULT '',
      custom_domain TEXT NOT NULL DEFAULT '',
      social_webhook_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS blog_posts (
      slug TEXT PRIMARY KEY,
      site_slug TEXT NOT NULL DEFAULT 'aitherium',
      post_slug TEXT NOT NULL DEFAULT '',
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
      cover_image TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'openaw',
      created_by TEXT NOT NULL DEFAULT 'system',
      updated_by TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_blog_posts_track_status ON blog_posts(track, status, published_at DESC, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS blog_sync_runs (
      id TEXT PRIMARY KEY,
      site_slug TEXT NOT NULL DEFAULT 'aitherium',
      ran_at TEXT NOT NULL,
      ran_by TEXT NOT NULL,
      veil_count INTEGER NOT NULL DEFAULT 0,
      engineering_count INTEGER NOT NULL DEFAULT 0,
      journal_count INTEGER NOT NULL DEFAULT 0,
      substack_matched INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS blog_webhook_deliveries (
      id TEXT PRIMARY KEY,
      site_slug TEXT NOT NULL,
      post_slug TEXT NOT NULL DEFAULT '',
      event TEXT NOT NULL DEFAULT 'post.published',
      target_url TEXT NOT NULL,
      status_code INTEGER NOT NULL DEFAULT 0,
      ok INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      response_snippet TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS blog_subscribers (
      id TEXT PRIMARY KEY,
      site_slug TEXT NOT NULL,
      email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      unsubscribe_token TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'web',
      created_at TEXT NOT NULL,
      UNIQUE(site_slug, email)
    )`,
    `CREATE TABLE IF NOT EXISTS blog_media (
      id TEXT PRIMARY KEY,
      site_slug TEXT NOT NULL,
      filename TEXT NOT NULL,
      content_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      data_b64 TEXT NOT NULL,
      uploaded_by TEXT NOT NULL DEFAULT 'member',
      created_at TEXT NOT NULL
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  // Safe additive column migrations for pre-existing live D1 tables
  for (const alterSql of [
    `ALTER TABLE blog_posts ADD COLUMN site_slug TEXT NOT NULL DEFAULT 'aitherium'`,
    `ALTER TABLE blog_posts ADD COLUMN post_slug TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE blog_posts ADD COLUMN cover_image TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE blog_sync_runs ADD COLUMN site_slug TEXT NOT NULL DEFAULT 'aitherium'`,
    `ALTER TABLE blog_sites ADD COLUMN webhook_secret TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE blog_sites ADD COLUMN custom_domain TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE blog_sites ADD COLUMN social_webhook_url TEXT NOT NULL DEFAULT ''`
  ]) {
    try {
      await env.DB.prepare(alterSql).run();
    } catch {
      // Column already exists
    }
  }
  for (const idxSql of [
    `CREATE INDEX IF NOT EXISTS idx_blog_posts_site_track ON blog_posts(site_slug, track, status, published_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_blog_webhook_deliveries_site ON blog_webhook_deliveries(site_slug, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_blog_subscribers_site_status ON blog_subscribers(site_slug, status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_blog_subscribers_token ON blog_subscribers(unsubscribe_token)`,
    `CREATE INDEX IF NOT EXISTS idx_blog_media_site ON blog_media(site_slug, created_at DESC)`
  ]) {
    try {
      await env.DB.prepare(idxSql).run();
    } catch {
      // Index already exists
    }
  }

  // Seed default Aitherium publication idempotently
  const now = new Date().toISOString();
  const seedSecret = generateWebhookSecret();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO blog_sites
     (slug, owner_id, owner_login, project_slug, name, description, hosting_mode, website_url, import_rss_url,
      substack_url, substack_track, eng_label, journal_label, publish_webhook_url, github_repo, webhook_secret, custom_domain, social_webhook_url, created_at, updated_at)
     VALUES ('aitherium', 'system', 'david', 'aitherium', 'Aitherium',
             'Aitherium Engineering logs (blog.aitherium.com) and Journal founder/ecosystem essays (blog + Substack).',
             'hybrid', ?, ?, ?, 'journal', 'Engineering', 'Journal', '', 'Aitherium/AitherOS', ?, 'blog.aitherium.com', '', ?, ?)`
  ).bind(DEFAULT_BLOG_ORIGIN, DEFAULT_VEIL_FEED, DEFAULT_SUBSTACK_URL, seedSecret, now, now).run();

  try {
    await env.DB.prepare(
      `UPDATE blog_sites SET webhook_secret = ? WHERE slug = 'aitherium' AND (webhook_secret IS NULL OR webhook_secret = '')`
    ).bind(seedSecret).run();
  } catch {
    // Ignore if read-only
  }

  blogsTablesReady.add(env.DB);
}

async function ensureSiteWebhookSecret(env, site) {
  if (!site) return site;
  if (site.webhook_secret) return site;
  const secret = generateWebhookSecret();
  try {
    await env.DB.prepare("UPDATE blog_sites SET webhook_secret = ? WHERE slug = ?").bind(secret, site.slug).run();
  } catch {
    // Fallback to in-memory secret
  }
  return { ...site, webhook_secret: secret };
}

export async function getBlogSite(env, rawSiteSlug) {
  await ensureBlogsTables(env);
  const slug = normalizeSiteSlug(rawSiteSlug);
  const row = await env.DB.prepare("SELECT * FROM blog_sites WHERE slug = ? LIMIT 1").bind(slug).first();
  return row || null;
}

export function formatSiteRow(row, origin = "https://www.openaw.org", canManage = false) {
  const base = (origin || "https://www.openaw.org").replace(/\/+$/, "");
  const s = row.slug;
  const engRss = s === DEFAULT_SITE_SLUG ? `${base}/api/blogs/rss/engineering.xml` : `${base}/api/blogs/sites/${encodeURIComponent(s)}/rss/engineering.xml`;
  const jrnRss = s === DEFAULT_SITE_SLUG ? `${base}/api/blogs/rss/journal.xml` : `${base}/api/blogs/sites/${encodeURIComponent(s)}/rss/journal.xml`;
  const allRss = `${base}/api/blogs/sites/${encodeURIComponent(s)}/rss/all.xml`;
  const jsonFeed = `${base}/api/blogs/sites/${encodeURIComponent(s)}/feed.json`;
  const hostedUrl = `${base}/b/${encodeURIComponent(s)}`;
  const substackImportFeed = row.substack_track === "engineering"
    ? engRss
    : row.substack_track === "both"
      ? allRss
      : row.substack_track === "none"
        ? ""
        : jrnRss;

  const out = {
    slug: s,
    owner_id: row.owner_id,
    owner_login: row.owner_login,
    project_slug: row.project_slug || "",
    name: row.name,
    description: row.description || "",
    hosting_mode: row.hosting_mode || "openaw_hosted",
    website_url: row.website_url || "",
    custom_domain: row.custom_domain || "",
    import_rss_url: row.import_rss_url || "",
    substack_url: row.substack_url || "",
    substack_track: row.substack_track || "journal",
    eng_label: row.eng_label || "Engineering",
    journal_label: row.journal_label || "Journal",
    publish_webhook_url: row.publish_webhook_url || "",
    social_webhook_url: row.social_webhook_url || "",
    webhook_secret_configured: Boolean(row.webhook_secret),
    github_repo: row.github_repo || "",
    can_manage: Boolean(canManage),
    urls: {
      hosted_blog: hostedUrl,
      studio: `${base}/blogs?site=${encodeURIComponent(s)}`,
      rss_all: allRss,
      rss_engineering: engRss,
      rss_journal: jrnRss,
      substack_import_rss: substackImportFeed,
      json_feed: jsonFeed,
      subscribe: `${base}/api/blogs/sites/${encodeURIComponent(s)}/subscribe`,
      media_upload: `${base}/api/blogs/sites/${encodeURIComponent(s)}/media`,
      webhook_deliveries: `${base}/api/blogs/sites/${encodeURIComponent(s)}/webhooks/deliveries`
    },
    created_at: row.created_at,
    updated_at: row.updated_at
  };
  if (canManage) {
    out.webhook_secret = row.webhook_secret || "";
  }
  return out;
}

function formatBlogRow(row, includeBody = false, site = null, origin = "https://www.openaw.org") {
  const track = normalizeBlogTrack(row.track) || "engineering";
  const tags = safeJsonArray(row.tags_json);
  const siteSlug = row.site_slug || DEFAULT_SITE_SLUG;
  const pSlug = displayPostSlug(row);
  const baseOrigin = (origin || "https://www.openaw.org").replace(/\/+$/, "");
  const hostedUrl = `${baseOrigin}/b/${encodeURIComponent(siteSlug)}/${encodeURIComponent(pSlug)}`;
  const defaultCanonical = site
    ? buildCanonicalPostUrl(site, pSlug, baseOrigin)
    : (siteSlug === DEFAULT_SITE_SLUG ? `${DEFAULT_BLOG_ORIGIN}/blog/${pSlug}` : hostedUrl);

  const out = {
    slug: pSlug,
    site_slug: siteSlug,
    title: row.title,
    excerpt: row.excerpt || "",
    track,
    track_pinned: Boolean(row.track_pinned),
    status: row.status || "draft",
    published_at: row.published_at || "",
    tags,
    author: row.author || "Author",
    canonical_url: row.canonical_url || defaultCanonical,
    hosted_url: hostedUrl,
    markdown_url: `${baseOrigin}/api/blogs/sites/${encodeURIComponent(siteSlug)}/posts/${encodeURIComponent(pSlug)}.md`,
    substack_sync: row.substack_sync || defaultSubstackSyncFor(track, site),
    substack_url: row.substack_url || "",
    cover_image: row.cover_image || "",
    source: row.source || "openaw",
    created_by: row.created_by || "system",
    updated_by: row.updated_by || "system",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
  if (includeBody) out.content_md = row.content_md || "";
  return out;
}

function buildTrackRss(posts, track, origin, site = null) {
  const sSlug = (site && site.slug) || DEFAULT_SITE_SLUG;
  const siteName = (site && site.name) || "Aitherium";
  const label = track === "all"
    ? "All Posts"
    : track === "journal"
      ? ((site && site.journal_label) || "Journal")
      : ((site && site.eng_label) || "Engineering");
  const info = BLOG_TRACK_INFO[track] || { description: `${siteName} dual-blog RSS feed.` };
  const base = origin.replace(/\/+$/, "");
  const selfUrl = sSlug === DEFAULT_SITE_SLUG && track !== "all"
    ? `${base}/api/blogs/rss/${track}.xml`
    : `${base}/api/blogs/sites/${encodeURIComponent(sSlug)}/rss/${track}.xml`;
  const channelLink = (site && site.hosting_mode !== "openaw_hosted" && site.website_url)
    ? `${site.website_url.replace(/\/+$/, "")}${track === "all" ? "" : `?track=${track}`}`
    : `${base}/b/${encodeURIComponent(sSlug)}${track === "all" ? "" : `/${track}`}`;

  const itemsXml = posts.map((p) => {
    const link = p.canonical_url || p.hosted_url;
    const dt = p.published_at ? new Date(p.published_at) : new Date(p.updated_at);
    const pubDate = !Number.isNaN(dt.getTime()) ? dt.toUTCString() : "";
    const cats = (p.tags || []).map((t) => `<category>${xmlEscape(t)}</category>`).join("\n      ");
    return `    <item>
      <title>${xmlEscape(p.title)}</title>
      <link>${xmlEscape(link)}</link>
      <guid isPermaLink="true">${xmlEscape(link)}</guid>
      ${pubDate ? `<pubDate>${pubDate}</pubDate>` : ""}
      <dc:creator>${xmlEscape(p.author || siteName)}</dc:creator>
      ${cats}
      <description>${xmlEscape(p.excerpt || "")}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xmlEscape(`${siteName} ${label}`)}</title>
    <link>${xmlEscape(channelLink)}</link>
    <description>${xmlEscape((site && site.description) || info.description)}</description>
    <language>en-us</language>
    <atom:link href="${xmlEscape(selfUrl)}" rel="self" type="application/rss+xml"/>
${itemsXml.join("\n")}
  </channel>
</rss>
`;
}

function buildJsonFeed(posts, site, origin) {
  const base = (origin || "https://www.openaw.org").replace(/\/+$/, "");
  const s = site.slug;
  return {
    version: "https://jsonfeed.org/version/1.1",
    title: site.name,
    home_page_url: site.hosting_mode !== "openaw_hosted" && site.website_url ? site.website_url : `${base}/b/${encodeURIComponent(s)}`,
    feed_url: `${base}/api/blogs/sites/${encodeURIComponent(s)}/feed.json`,
    description: site.description || `${site.name} dual-track publication on openAW`,
    _openaw: {
      site_slug: s,
      hosting_mode: site.hosting_mode,
      eng_label: site.eng_label,
      journal_label: site.journal_label,
      substack_url: site.substack_url || null,
      rss_engineering: `${base}/api/blogs/sites/${encodeURIComponent(s)}/rss/engineering.xml`,
      rss_journal: `${base}/api/blogs/sites/${encodeURIComponent(s)}/rss/journal.xml`
    },
    items: posts.map((p) => ({
      id: p.hosted_url,
      url: p.canonical_url || p.hosted_url,
      external_url: p.substack_url || undefined,
      image: p.cover_image ? (p.cover_image.startsWith("/") ? `${base}${p.cover_image}` : p.cover_image) : undefined,
      title: p.title,
      summary: p.excerpt || "",
      content_text: p.content_md || p.excerpt || "",
      date_published: p.published_at || p.created_at,
      date_modified: p.updated_at,
      authors: [{ name: p.author || site.name }],
      tags: [p.track, ...(p.tags || [])],
      _openaw: {
        slug: p.slug,
        track: p.track,
        hosted_url: p.hosted_url,
        markdown_url: p.markdown_url,
        cover_image: p.cover_image || "",
        substack_sync: p.substack_sync
      }
    }))
  };
}

function markdownToReaderHtml(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inList = false;
  let inCode = false;
  let codeBuf = [];
  const fmt = (s) =>
    htmlEscape(s)
      .replace(/!\[([^\]]*)\]\(((?:https:\/\/|\/api\/blogs\/sites\/[a-z0-9-]+\/media\/)[^)\s]+)\)/g, '<img class="art-img" src="$2" alt="$1" loading="lazy">')
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith("```")) {
      if (inList) { out.push("</ul>"); inList = false; }
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        inCode = false;
        out.push(`<pre><code>${htmlEscape(codeBuf.join("\n"))}</code></pre>`);
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }
    const t = rawLine.trim();
    if (!t) {
      if (inList) { out.push("</ul>"); inList = false; }
      continue;
    }
    if (t.startsWith("### ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<h3>${fmt(t.slice(4))}</h3>`); }
    else if (t.startsWith("## ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<h2>${fmt(t.slice(3))}</h2>`); }
    else if (t.startsWith("# ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<h1>${fmt(t.slice(2))}</h1>`); }
    else if (t.startsWith("> ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<blockquote>${fmt(t.slice(2))}</blockquote>`); }
    else if (t.startsWith("- ") || t.startsWith("* ")) { if (!inList) { out.push("<ul>"); inList = true; } out.push(`<li>${fmt(t.slice(2))}</li>`); }
    else { if (inList) { out.push("</ul>"); inList = false; } out.push(`<p>${fmt(t)}</p>`); }
  }
  if (inCode) out.push(`<pre><code>${htmlEscape(codeBuf.join("\n"))}</code></pre>`);
  if (inList) out.push("</ul>");
  return out.join("\n");
}

function renderMarkdownDownload(post, site) {
  const fm = [
    "---",
    `title: "${String(post.title || "").replace(/"/g, '\\"')}"`,
    `slug: "${post.slug}"`,
    `site: "${site.slug}"`,
    `track: "${post.track}"`,
    `status: "${post.status}"`,
    `author: "${String(post.author || "").replace(/"/g, '\\"')}"`,
    post.published_at ? `publishedAt: "${post.published_at}"` : null,
    post.excerpt ? `excerpt: "${String(post.excerpt).replace(/"/g, '\\"')}"` : null,
    post.tags && post.tags.length ? `tags: [${post.tags.map((t) => `"${t}"`).join(", ")}]` : null,
    post.cover_image ? `cover_image: "${String(post.cover_image).replace(/"/g, '\\"')}"` : null,
    `canonical_url: "${post.canonical_url}"`,
    "---"
  ].filter(Boolean).join("\n");
  return `${fm}\n\n${post.content_md || post.excerpt || ""}\n`;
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

function isWriteActor(actor) {
  if (!actor || !actor.user) return false;
  if (actor.via === "token" && !hasWriteScope(actor.scope)) return false;
  return true;
}

async function canManageSite(env, actor, site, isSiteAdmin) {
  if (!isWriteActor(actor) || !site) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(actor.user, env)) return true;
  if (site.owner_id && site.owner_id === actor.user.id) return true;
  if (site.project_slug) {
    try {
      const row = await env.DB.prepare(
        `SELECT m.role FROM memberships m JOIN projects p ON p.id = m.project_id
         WHERE p.slug = ? AND m.user_id = ? LIMIT 1`
      ).bind(site.project_slug, actor.user.id).first();
      const allowed = site.slug === DEFAULT_SITE_SLUG ? ["owner", "lead"] : ["owner", "lead", "contributor"];
      if (row && allowed.includes(row.role)) return true;
    } catch {
      // projects/memberships table absent in minimal test harnesses
    }
  }
  return false;
}

async function recordWebhookDelivery(env, row) {
  try {
    await env.DB.prepare(
      `INSERT INTO blog_webhook_deliveries
       (id, site_slug, post_slug, event, target_url, status_code, ok, duration_ms, response_snippet, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      row.id,
      row.site_slug,
      row.post_slug || "",
      row.event || "post.published",
      row.target_url || "",
      Number(row.status_code || 0),
      row.ok ? 1 : 0,
      Number(row.duration_ms || 0),
      String(row.response_snippet || "").slice(0, 500),
      row.created_at || new Date().toISOString()
    ).run();
  } catch {
    // Non-fatal logging error
  }
}

export async function deliverSignedWebhook(env, siteRow, post, origin, opts = {}) {
  const targetUrl = isSafePublicHttpsUrl(opts.targetUrl);
  if (!targetUrl || !siteRow || !post) return null;
  const site = await ensureSiteWebhookSecret(env, siteRow);
  const event = String(opts.event || "post.published");
  const deliveryId = `whd_${Date.now().toString(36)}_${randomHex(4)}`;
  const emittedAt = new Date().toISOString();
  const markdownFull = renderMarkdownDownload(post, site);
  const payloadObj = {
    event,
    delivery_id: deliveryId,
    emitted_at: emittedAt,
    test: Boolean(opts.test),
    site_slug: site.slug,
    post_slug: post.slug,
    track: post.track,
    canonical_url: post.canonical_url,
    substack_sync: post.substack_sync,
    github_repo: site.github_repo || "",
    markdown_full: markdownFull,
    site: formatSiteRow(site, origin, false),
    post: { ...post, markdown_full: markdownFull }
  };
  const rawBody = JSON.stringify(payloadObj);
  const sigHex = await computeHmacSha256Hex(site.webhook_secret, rawBody);
  const signatureHeader = `sha256=${sigHex}`;
  const doFetch = opts.fetcher || globalThis.fetch;

  const started = Date.now();
  let statusCode = 0;
  let ok = false;
  let responseSnippet = "";
  try {
    const res = await doFetch(targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=utf-8",
        "user-agent": "openaw-blogs-webhook/1.1",
        "x-openaw-event": event,
        "x-openaw-delivery": deliveryId,
        "x-openaw-timestamp": emittedAt,
        "x-openaw-site": site.slug,
        "x-openaw-signature": signatureHeader
      },
      body: rawBody,
      signal: AbortSignal.timeout(8000)
    });
    statusCode = res ? Number(res.status || 0) : 0;
    ok = Boolean(res && res.ok);
    if (res) {
      responseSnippet = String(await res.text().catch(() => "")).slice(0, 500);
    }
  } catch (err) {
    statusCode = 0;
    ok = false;
    responseSnippet = `error: ${String(err && err.message ? err.message : err).slice(0, 480)}`;
  }
  const durationMs = Math.max(0, Date.now() - started);
  const record = {
    id: deliveryId,
    site_slug: site.slug,
    post_slug: post.slug || "",
    event,
    target_url: targetUrl,
    status_code: statusCode,
    ok,
    duration_ms: durationMs,
    response_snippet: responseSnippet,
    created_at: emittedAt
  };
  await recordWebhookDelivery(env, record);
  return {
    ...record,
    signature_header: signatureHeader
  };
}

async function writebackPostToGithub(env, site, post, fetcher = globalThis.fetch) {
  const token = env && env.GITHUB_BLOG_WRITEBACK_TOKEN ? String(env.GITHUB_BLOG_WRITEBACK_TOKEN).trim() : "";
  const repoRaw = site && site.github_repo ? String(site.github_repo).trim() : "";
  if (!token || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repoRaw) || !post || !post.slug) return null;
  const safeSlug = slugifyBlog(post.slug);
  const defaultPrefix = site.slug === DEFAULT_SITE_SLUG ? "AitherOS/apps/AitherVeil/content/blog" : "content/blog";
  const prefix = String((env && env.GITHUB_BLOG_WRITEBACK_PATH) || defaultPrefix)
    .replace(/\.\./g, "")
    .replace(/^\/+|\/+$/g, "");
  const filePath = prefix ? `${prefix}/${safeSlug}.md` : `${safeSlug}.md`;
  const branch = env && env.GITHUB_BLOG_WRITEBACK_BRANCH ? String(env.GITHUB_BLOG_WRITEBACK_BRANCH).trim() : "";
  const apiUrl = `https://api.github.com/repos/${repoRaw}/contents/${filePath}`;
  const ghHeaders = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "user-agent": "openaw-blogs-writeback/1.0"
  };

  const started = Date.now();
  const deliveryId = `ghw_${Date.now().toString(36)}_${randomHex(4)}`;
  const createdAt = new Date().toISOString();
  let statusCode = 0;
  let ok = false;
  let responseSnippet = "";
  try {
    let existingSha = "";
    const getUrl = branch ? `${apiUrl}?ref=${encodeURIComponent(branch)}` : apiUrl;
    const checkRes = await fetcher(getUrl, { method: "GET", headers: ghHeaders, signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (checkRes && checkRes.ok) {
      const meta = await checkRes.json().catch(() => null);
      if (meta && typeof meta.sha === "string") existingSha = meta.sha;
    }
    const markdownFull = renderMarkdownDownload(post, site);
    const putBody = {
      message: `blog(${site.slug}): publish ${safeSlug}`,
      content: utf8ToBase64(markdownFull)
    };
    if (existingSha) putBody.sha = existingSha;
    if (branch) putBody.branch = branch;

    const putRes = await fetcher(apiUrl, {
      method: "PUT",
      headers: ghHeaders,
      body: JSON.stringify(putBody),
      signal: AbortSignal.timeout(8000)
    });
    statusCode = putRes ? Number(putRes.status || 0) : 0;
    ok = Boolean(putRes && putRes.ok);
    if (putRes) responseSnippet = String(await putRes.text().catch(() => "")).slice(0, 500);
  } catch (err) {
    statusCode = 0;
    ok = false;
    responseSnippet = `error: ${String(err && err.message ? err.message : err).slice(0, 480)}`;
  }
  const durationMs = Math.max(0, Date.now() - started);
  const record = {
    id: deliveryId,
    site_slug: site.slug,
    post_slug: safeSlug,
    event: "github.writeback",
    target_url: apiUrl,
    status_code: statusCode,
    ok,
    duration_ms: durationMs,
    response_snippet: responseSnippet,
    created_at: createdAt
  };
  await recordWebhookDelivery(env, record);
  return record;
}

async function firePublishWebhook(env, ctx, site, post, origin) {
  if (!site || !post || post.status !== "published") return [];
  const targets = [];
  const pubUrl = isSafePublicHttpsUrl(site.publish_webhook_url);
  if (pubUrl) targets.push(pubUrl);
  const socUrl = isSafePublicHttpsUrl(site.social_webhook_url);
  if (socUrl && socUrl !== pubUrl) targets.push(socUrl);

  const hasGhWriteback = Boolean(
    env && env.GITHUB_BLOG_WRITEBACK_TOKEN && site.github_repo && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(String(site.github_repo).trim())
  );
  if (!targets.length && !hasGhWriteback) return [];

  const deliveries = [];
  for (const targetUrl of targets) {
    const rec = await deliverSignedWebhook(env, site, post, origin, { targetUrl, event: "post.published", test: false });
    if (rec) deliveries.push(rec);
  }
  if (hasGhWriteback) {
    const ghRec = await writebackPostToGithub(env, site, post);
    if (ghRec) deliveries.push(ghRec);
  }
  return deliveries;
}

async function countActiveSubscribers(env, siteSlug) {
  try {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM blog_subscribers WHERE site_slug = ? AND status = 'active'"
    ).bind(siteSlug).first();
    return Number((row && row.n) || 0);
  } catch {
    return 0;
  }
}

async function computeCounts(env, siteSlug, includeDrafts) {
  const where = includeDrafts ? "WHERE site_slug = ?" : "WHERE site_slug = ? AND status = 'published'";
  const rows = (await env.DB.prepare(
    `SELECT track, status, substack_sync, COUNT(*) AS n FROM blog_posts ${where} GROUP BY track, status, substack_sync`
  ).bind(siteSlug).all()).results || [];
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
    if (r.status === "published") {
      if (r.substack_sync === "synced") counts.substack_synced += n;
      else if (r.substack_sync === "auto") counts.substack_pending += n;
    }
  }
  counts.subscribers = await countActiveSubscribers(env, siteSlug);
  return counts;
}

export async function syncLiveBlogs(env, actorLogin = "system", opts = {}) {
  await ensureBlogsTables(env);
  const siteSlug = normalizeSiteSlug(opts.siteSlug || DEFAULT_SITE_SLUG);
  const site = (await getBlogSite(env, siteSlug)) || {
    slug: siteSlug,
    name: siteSlug,
    hosting_mode: siteSlug === DEFAULT_SITE_SLUG ? "hybrid" : "openaw_hosted",
    website_url: siteSlug === DEFAULT_SITE_SLUG ? DEFAULT_BLOG_ORIGIN : "",
    import_rss_url: siteSlug === DEFAULT_SITE_SLUG ? DEFAULT_VEIL_FEED : "",
    substack_url: siteSlug === DEFAULT_SITE_SLUG ? DEFAULT_SUBSTACK_URL : "",
    substack_track: "journal"
  };

  const doFetch = opts.fetcher || globalThis.fetch;
  const feedUrl = opts.feedUrl || site.import_rss_url || (siteSlug === DEFAULT_SITE_SLUG ? ((env && env.VEIL_BLOG_RSS_URL) || DEFAULT_VEIL_FEED) : "");
  const substackUrl = opts.substackArchiveUrl || substackArchiveFromUrl(site.substack_url) || (siteSlug === DEFAULT_SITE_SLUG ? ((env && env.SUBSTACK_ARCHIVE_URL) || DEFAULT_SUBSTACK_ARCHIVE) : "");
  const now = new Date().toISOString();
  const notes = [];

  let rssItems = [];
  if (feedUrl) {
    try {
      const res = await doFetch(feedUrl, { headers: { "User-Agent": "openaw-blogs-sync/1.0" } });
      if (res && res.ok) {
        rssItems = parseRssItems(await res.text());
      } else {
        notes.push(`rss_http_${res ? res.status : "err"}`);
      }
    } catch (err) {
      notes.push(`rss_err:${String(err && err.message ? err.message : err).slice(0, 80)}`);
    }
  } else {
    notes.push("no_import_rss_configured");
  }

  const substackByTitle = new Map();
  if (substackUrl) {
    try {
      const sRes = await doFetch(substackUrl, { headers: { "User-Agent": "openaw-blogs-sync/1.0" } });
      if (sRes && sRes.ok) {
        const payload = await sRes.json();
        const posts = Array.isArray(payload) ? payload : (Array.isArray(payload && payload.posts) ? payload.posts : []);
        for (const p of posts) {
          const key = normTitle(p && p.title);
          if (key) substackByTitle.set(key, sanitizeHttpsUrl((p && p.canonical_url) || ""));
        }
      } else {
        notes.push(`substack_http_${sRes ? sRes.status : "err"}`);
      }
    } catch (err) {
      notes.push(`substack_err:${String(err && err.message ? err.message : err).slice(0, 80)}`);
    }
  }

  let engCount = 0;
  let jrnCount = 0;
  let substackMatched = 0;

  for (const it of rssItems) {
    const dbKey = storageSlug(siteSlug, it.slug);
    const existing = await env.DB.prepare(
      "SELECT slug, track, track_pinned, substack_sync, substack_url FROM blog_posts WHERE slug = ?"
    ).bind(dbKey).first();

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
        : defaultSubstackSyncFor(track, site);

    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts
         SET title = ?, excerpt = ?, track = ?, status = 'published',
             published_at = CASE WHEN ? != '' THEN ? ELSE published_at END,
             tags_json = ?, author = ?, canonical_url = ?,
             substack_sync = ?, substack_url = ?, updated_by = ?, updated_at = ?
         WHERE slug = ?`
      ).bind(
        it.title, it.excerpt, track, it.published_at, it.published_at,
        JSON.stringify(it.tags), it.author, it.canonical_url,
        nextSubstackSync, nextSubstackUrl, actorLogin, now, dbKey
      ).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, site_slug, post_slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author,
          canonical_url, substack_sync, substack_url, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', ?, 0, 'published', ?, ?, ?, ?, ?, ?, 'rss_sync', ?, ?, ?, ?)`
      ).bind(
        dbKey, siteSlug, it.slug, it.title, it.excerpt, track, it.published_at || now,
        JSON.stringify(it.tags), it.author, it.canonical_url, nextSubstackSync, nextSubstackUrl,
        actorLogin, actorLogin, now, now
      ).run();
    }
  }

  // Also cross-match already-published native posts against Substack archive!
  if (substackByTitle.size > 0) {
    const existingPosts = (await env.DB.prepare(
      "SELECT slug, title, substack_url FROM blog_posts WHERE site_slug = ? AND status = 'published'"
    ).bind(siteSlug).all()).results || [];
    for (const row of existingPosts) {
      if (row.substack_url) continue;
      const mUrl = substackByTitle.get(normTitle(row.title));
      if (mUrl) {
        substackMatched += 1;
        await env.DB.prepare(
          "UPDATE blog_posts SET substack_sync = 'synced', substack_url = ?, updated_at = ? WHERE slug = ?"
        ).bind(mUrl, now, row.slug).run();
      }
    }
  }

  const runId = `bsync_${Date.now().toString(36)}`;
  await env.DB.prepare(
    `INSERT INTO blog_sync_runs (id, site_slug, ran_at, ran_by, veil_count, engineering_count, journal_count, substack_matched, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(runId, siteSlug, now, actorLogin, rssItems.length, engCount, jrnCount, substackMatched, notes.join("; ")).run();

  return {
    ok: true,
    site: siteSlug,
    run_id: runId,
    ran_at: now,
    veil_count: rssItems.length,
    engineering_count: engCount,
    journal_count: jrnCount,
    substack_matched: substackMatched,
    notes
  };
}

// ── Hosted Obsidian Public Blog Reader (/b, /b/:site, /b/:site/:post) ────────

const READER_CSS = `
:root{--bg:#07080B;--surface:#0C0E13;--surface2:#12151D;--border:rgba(255,255,255,.09);--text:#EDEFF5;--muted:rgba(237,239,245,.6);--cyan:#5FA8FF;--emerald:#38D39F;--mono:"JetBrains Mono",ui-monospace,monospace;--sans:"Inter",system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--sans);line-height:1.65;color-scheme:dark}
a{color:var(--cyan);text-decoration:none}a:hover{text-decoration:underline}
.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 24px;background:var(--surface);border-bottom:1px solid var(--border)}
.brand{display:flex;align-items:center;gap:10px;font-weight:700}.mono{font-family:var(--mono);font-size:12px}
.links{display:flex;flex-wrap:wrap;gap:8px}.pill{font-family:var(--mono);font-size:11px;padding:3px 9px;border:1px solid var(--border);border-radius:5px;color:var(--muted);background:var(--surface2)}
.pill-eng{color:var(--cyan);border-color:rgba(95,168,255,.35)}.pill-jrn{color:var(--emerald);border-color:rgba(56,211,159,.35)}
.wrap{max-width:860px;margin:0 auto;padding:32px 20px 72px}
.hero{margin-bottom:28px;padding-bottom:20px;border-bottom:1px solid var(--border)}
.hero h1{margin:0 0 8px;font-size:32px;letter-spacing:-.02em;line-height:1.2}.hero p{margin:0;color:var(--muted)}
.tabs{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.tab{font-family:var(--mono);font-size:12px;padding:6px 12px;border:1px solid var(--border);border-radius:6px;color:var(--muted);background:var(--surface)}
.tab.active{color:var(--text);border-color:var(--cyan);background:var(--surface2)}
.cards{display:grid;gap:12px}.card{display:block;padding:18px 20px;background:var(--surface);border:1px solid var(--border);border-radius:8px;color:var(--text)}
.card:hover{border-color:var(--cyan);text-decoration:none}.card h2{margin:8px 0 6px;font-size:19px}.card p{margin:0;color:var(--muted);font-size:14px}
.meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-family:var(--mono);font-size:11.5px;color:var(--muted)}
article h1,article h2,article h3{margin-top:28px;line-height:1.25}article pre{background:var(--surface);border:1px solid var(--border);padding:14px;border-radius:6px;overflow-x:auto;font-family:var(--mono);font-size:12.5px}
article code{font-family:var(--mono);font-size:13px;background:var(--surface2);padding:2px 5px;border-radius:4px}
article blockquote{margin:16px 0;padding:8px 16px;border-left:3px solid var(--cyan);background:var(--surface);color:var(--muted)}
article img.art-img,.cover-img{display:block;max-width:100%;height:auto;border-radius:8px;border:1px solid var(--border);margin:16px 0}
.card-cover{display:block;width:100%;max-height:220px;object-fit:cover;border-radius:6px;border:1px solid var(--border);margin-bottom:12px}
.sub-card{margin-top:40px;padding:22px 24px;background:var(--surface);border:1px solid var(--border);border-radius:10px;display:flex;flex-direction:column;gap:14px}
.sub-eyebrow{font-family:var(--mono);font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--emerald)}
.sub-card h3{margin:2px 0 4px;font-size:20px;letter-spacing:-.01em}
.sub-card p{margin:0;color:var(--muted);font-size:14px}
.sub-form{display:flex;flex-wrap:wrap;gap:10px}
.sub-form input[type="email"]{flex:1 1 240px;min-width:0;padding:10px 12px;border-radius:6px;border:1px solid rgba(255,255,255,.16);background:var(--bg);color:var(--text);font-family:var(--mono);font-size:13px}
.sub-form input[type="email"]:focus{outline:none;border-color:var(--cyan)}
.sub-form button{padding:10px 18px;border-radius:6px;border:1px solid rgba(95,168,255,.5);background:rgba(95,168,255,.14);color:#EAF4FF;font-family:var(--sans);font-size:13px;font-weight:600;cursor:pointer}
.sub-form button:hover{background:rgba(95,168,255,.24)}
.sub-alt{font-family:var(--mono);font-size:11.5px;color:var(--muted)}
`;

function renderSubscribeCard(site, sourceTag, returnPath) {
  return `<section class="sub-card" aria-label="Subscribe to ${htmlEscape(site.name)}">
      <div>
        <div class="sub-eyebrow">Newsletter · Direct Dispatches</div>
        <h3>Subscribe to ${htmlEscape(site.name)}</h3>
        <p>Get new posts from ${htmlEscape(site.name)} directly in your inbox — sovereign list, 1-click unsubscribe anytime.</p>
      </div>
      <form class="sub-form" method="post" action="/api/blogs/sites/${encodeURIComponent(site.slug)}/subscribe">
        <input type="hidden" name="source" value="${htmlEscape(sourceTag)}">
        <input type="hidden" name="return_to" value="${htmlEscape(returnPath)}">
        <input type="email" name="email" required maxlength="254" placeholder="you@domain.com" aria-label="Email address" autocomplete="email">
        <button type="submit">Subscribe</button>
      </form>
      <div class="sub-alt">${site.substack_url ? `Also on <a href="${htmlEscape(site.substack_url)}" target="_blank" rel="noopener">Substack ↗</a> · ` : ""}Prefer RSS? <a href="${htmlEscape(site.urls.rss_all)}">RSS 2.0</a> · <a href="${htmlEscape(site.urls.json_feed)}">JSON Feed</a></div>
    </section>`;
}

function renderReaderNoticePage({ title, heading, message, backHref = "/b", backLabel = "← Back to Publications", extraHtml = "", status = 200 }) {
  const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEscape(title)} · openAW</title><style>${READER_CSS}</style></head>
<body>
  <header class="top">
    <div class="brand"><a href="/b">← openAW Publications</a></div>
    <div class="links"><a class="pill" href="${htmlEscape(backHref)}">${htmlEscape(backLabel)}</a></div>
  </header>
  <main class="wrap">
    <div class="sub-card">
      <div class="sub-eyebrow">Newsletter Subscription</div>
      <h1 style="margin:0;font-size:26px">${htmlEscape(heading)}</h1>
      <p>${htmlEscape(message)}</p>
      ${extraHtml}
      <div class="sub-alt"><a href="${htmlEscape(backHref)}">${htmlEscape(backLabel)}</a></div>
    </div>
  </main>
</body></html>`;
  return new Response(doc, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
  });
}

export async function handlePublicBlogPage(req, env, url, appOrigin, ctx = null) {
  const edgeCache = typeof caches !== "undefined" && caches && caches.default ? caches.default : null;
  const cacheUrl = new URL(url.pathname.replace(/\/+$/, "") || "/b", url.origin);
  const cacheReq = new Request(cacheUrl.toString(), { method: "GET" });
  if (edgeCache && req.method === "GET") {
    try {
      const cached = await edgeCache.match(cacheReq);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set("x-openaw-blog-cache", "HIT");
        return new Response(cached.body, { status: cached.status, headers: hitHeaders });
      }
    } catch {}
  }
  const res = await renderPublicBlogPageUncached(req, env, url, appOrigin);
  const resCc = res ? String(res.headers.get("cache-control") || "").toLowerCase() : "";
  if (edgeCache && req.method === "GET" && res && res.status === 200 && !resCc.includes("no-store") && !resCc.includes("private")) {
    try {
      const toCache = res.clone();
      const putPromise = edgeCache.put(cacheReq, toCache);
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(putPromise);
    } catch {}
  }
  return res;
}

function safeBlogDecode(raw) {
  try {
    return decodeURIComponent(raw || "");
  } catch {
    return null;
  }
}

async function renderPublicBlogPageUncached(req, env, url, appOrigin) {
  await ensureBlogsTables(env);
  const origin = typeof appOrigin === "function" ? appOrigin(env, url) : url.origin;
  const p = url.pathname.replace(/\/+$/, "") || "/b";
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=60, stale-while-revalidate=300"
  };

  // GET /b — Directory of all openAW publications
  if (p === "/b") {
    const sites = (await env.DB.prepare("SELECT * FROM blog_sites ORDER BY CASE WHEN slug='aitherium' THEN 0 ELSE 1 END, updated_at DESC LIMIT 100").all()).results || [];
    const cards = sites.map((row) => {
      const s = formatSiteRow(row, origin, false);
      return `<a class="card" href="/b/${encodeURIComponent(s.slug)}">
        <div class="meta">
          <span class="pill pill-eng">${htmlEscape(s.eng_label)}</span>
          <span class="pill pill-jrn">${htmlEscape(s.journal_label)}</span>
          <span class="pill">${htmlEscape(s.hosting_mode)}</span>
          ${s.substack_url ? `<span class="pill pill-jrn">Substack</span>` : ""}
        </div>
        <h2>${htmlEscape(s.name)}</h2>
        <p>${htmlEscape(s.description || `Dual-track publication by @${s.owner_login}`)}</p>
      </a>`;
    }).join("\n");

    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>openAW Publications — Free Dual-Track Blogs &amp; Substack CMS</title>
<meta name="description" content="Explore free dual-track engineering and journal publications hosted on openAW with RSS, Substack sync, JSON Feed, and webhooks."><style>${READER_CSS}</style></head>
<body>
  <header class="top">
    <div class="brand"><a href="/">← openAW</a><span>/</span><span>Publications</span></div>
    <div class="links"><a class="pill pill-eng" href="/blogs">Open Blog Studio / Create Yours →</a></div>
  </header>
  <main class="wrap">
    <div class="hero">
      <h1>openAW Publications</h1>
      <p>Every openAW member and org can host a free dual-track blog (Engineering + Journal), connect Substack via RSS, or plug into their own website via JSON Feed &amp; webhooks.</p>
    </div>
    <div class="cards">${cards || `<div class="card"><p>No publications yet. Visit <a href="/blogs">/blogs</a> to create one.</p></div>`}</div>
  </main>
</body></html>`;
    return new Response(req.method === "HEAD" ? null : doc, { status: 200, headers });
  }

  // Parse /b/:site[/engineering|/journal|/:postSlug]
  const parts = p.slice(3).split("/").filter(Boolean);
  const rawSitePart = safeBlogDecode(parts[0] || "");
  const rawSecondPart = safeBlogDecode(parts[1] || "");
  if (rawSitePart === null || rawSecondPart === null) {
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invalid URL</title><style>${READER_CSS}</style></head><body><main class="wrap"><h1>Invalid publication URL</h1><p><a href="/b">← Browse openAW Publications</a></p></main></body></html>`,
      { status: 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
    );
  }
  const siteSlug = normalizeSiteSlug(rawSitePart);
  const siteRow = await getBlogSite(env, siteSlug);
  if (!siteRow) {
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Publication not found</title><style>${READER_CSS}</style></head><body><main class="wrap"><h1>Publication "${htmlEscape(siteSlug)}" not found</h1><p><a href="/blogs">Create this publication in openAW Blog Studio →</a></p></main></body></html>`,
      { status: 404, headers }
    );
  }
  const site = formatSiteRow(siteRow, origin, false);
  const second = rawSecondPart.trim().toLowerCase();

  // Publication index: /b/:site, /b/:site/engineering, /b/:site/journal
  if (!second || second === "engineering" || second === "journal") {
    const trackFilter = second || "";
    const binds = [siteSlug];
    let sql = "SELECT * FROM blog_posts WHERE site_slug = ? AND status = 'published'";
    if (trackFilter) {
      sql += " AND track = ?";
      binds.push(trackFilter);
    }
    sql += " ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100";
    const rows = (await env.DB.prepare(sql).bind(...binds).all()).results || [];
    const posts = rows.map((r) => formatBlogRow(r, false, siteRow, origin));
    const cards = posts.map((post) => {
      const label = post.track === "journal" ? site.journal_label : site.eng_label;
      const pillCls = post.track === "journal" ? "pill-jrn" : "pill-eng";
      const dateStr = (post.published_at || post.updated_at || "").slice(0, 10);
      return `<a class="card" href="/b/${encodeURIComponent(site.slug)}/${encodeURIComponent(post.slug)}">
        ${post.cover_image ? `<img class="card-cover" src="${htmlEscape(post.cover_image)}" alt="${htmlEscape(post.title)}" loading="lazy">` : ""}
        <div class="meta">
          <span class="pill ${pillCls}">${htmlEscape(label)}</span>
          <span>${htmlEscape(dateStr)}</span>
          <span>by ${htmlEscape(post.author)}</span>
          ${post.substack_url ? `<span class="pill pill-jrn">Substack ✓</span>` : ""}
        </div>
        <h2>${htmlEscape(post.title)}</h2>
        <p>${htmlEscape(post.excerpt || "")}</p>
      </a>`;
    }).join("\n");

    const currentPath = `/b/${encodeURIComponent(site.slug)}${trackFilter ? `/${trackFilter}` : ""}`;
    const cleanOrigin = origin.replace(/\/+$/, "");
    const siteTitle = `${site.name} — ${trackFilter ? (trackFilter === "journal" ? site.journal_label : site.eng_label) : "Blog"} · openAW`;
    const siteDesc = site.description || site.name;
    const siteCanonical = `${cleanOrigin}${currentPath}`;
    const siteOgImage = `${cleanOrigin}/og.png`;
    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEscape(siteTitle)}</title>
<meta name="description" content="${htmlEscape(siteDesc)}">
<link rel="canonical" href="${htmlEscape(siteCanonical)}">
<meta property="og:site_name" content="openAW — Open Access World">
<meta property="og:type" content="website">
<meta property="og:title" content="${htmlEscape(siteTitle)}">
<meta property="og:description" content="${htmlEscape(siteDesc)}">
<meta property="og:url" content="${htmlEscape(siteCanonical)}">
<meta property="og:image" content="${htmlEscape(siteOgImage)}">
<meta property="og:image:secure_url" content="${htmlEscape(siteOgImage)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${htmlEscape(siteTitle)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${htmlEscape(siteTitle)}">
<meta name="twitter:description" content="${htmlEscape(siteDesc)}">
<meta name="twitter:image" content="${htmlEscape(siteOgImage)}">
<meta name="twitter:image:alt" content="${htmlEscape(siteTitle)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="${htmlEscape(site.name)} ${htmlEscape(site.eng_label)} RSS" href="${htmlEscape(site.urls.rss_engineering)}">
<link rel="alternate" type="application/rss+xml" title="${htmlEscape(site.name)} ${htmlEscape(site.journal_label)} RSS" href="${htmlEscape(site.urls.rss_journal)}">
<link rel="alternate" type="application/feed+json" title="${htmlEscape(site.name)} JSON Feed" href="${htmlEscape(site.urls.json_feed)}">
<style>${READER_CSS}</style></head>
<body>
  <header class="top">
    <div class="brand"><a href="/b">← Publications</a><span>/</span><span>${htmlEscape(site.name)}</span></div>
    <div class="links">
      ${site.website_url ? `<a class="pill" href="${htmlEscape(site.website_url)}" target="_blank" rel="noopener">Website ↗</a>` : ""}
      ${site.substack_url ? `<a class="pill pill-jrn" href="${htmlEscape(site.substack_url)}" target="_blank" rel="noopener">Substack ↗</a>` : ""}
      <a class="pill" href="${htmlEscape(site.urls.rss_engineering)}">${htmlEscape(site.eng_label)} RSS</a>
      <a class="pill" href="${htmlEscape(site.urls.rss_journal)}">${htmlEscape(site.journal_label)} RSS</a>
      <a class="pill" href="${htmlEscape(site.urls.json_feed)}">JSON Feed</a>
      <a class="pill pill-eng" href="${htmlEscape(site.urls.studio)}">Manage →</a>
    </div>
  </header>
  <main class="wrap">
    <div class="hero">
      <h1>${htmlEscape(site.name)}</h1>
      <p>${htmlEscape(site.description || `Published with openAW Dual-Blog Studio by @${site.owner_login}`)}</p>
      <div class="tabs">
        <a class="tab${!trackFilter ? " active" : ""}" href="/b/${encodeURIComponent(site.slug)}">All Posts</a>
        <a class="tab${trackFilter === "engineering" ? " active" : ""}" href="/b/${encodeURIComponent(site.slug)}/engineering">${htmlEscape(site.eng_label)}</a>
        <a class="tab${trackFilter === "journal" ? " active" : ""}" href="/b/${encodeURIComponent(site.slug)}/journal">${htmlEscape(site.journal_label)}</a>
      </div>
    </div>
    <div class="cards">${cards || `<div class="card"><p>No published posts in this track yet. Publish from <a href="${htmlEscape(site.urls.studio)}">Blog Studio</a> or <a href="/one?project=${encodeURIComponent(site.project_slug || site.slug)}">AitherOne Docs</a>.</p></div>`}</div>
    ${renderSubscribeCard(site, "site_index", currentPath)}
  </main>
</body></html>`;
    return new Response(req.method === "HEAD" ? null : doc, { status: 200, headers });
  }

  // Single hosted article: /b/:site/:postSlug
  const postSlug = slugifyBlog(second);
  const dbKey = storageSlug(siteSlug, postSlug);
  const row = await env.DB.prepare(
    "SELECT * FROM blog_posts WHERE (slug = ? OR (site_slug = ? AND post_slug = ?)) AND status = 'published' LIMIT 1"
  ).bind(dbKey, siteSlug, postSlug).first();
  if (!row) {
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Post not found</title><style>${READER_CSS}</style></head><body><main class="wrap"><h1>Post not found</h1><p><a href="/b/${encodeURIComponent(site.slug)}">← Back to ${htmlEscape(site.name)}</a></p></main></body></html>`,
      { status: 404, headers }
    );
  }
  const post = formatBlogRow(row, true, siteRow, origin);
  const bodyHtml = post.content_md
    ? markdownToReaderHtml(post.content_md)
    : `<p>${htmlEscape(post.excerpt || "")}</p>${post.canonical_url && post.canonical_url !== post.hosted_url ? `<p><a href="${htmlEscape(post.canonical_url)}" target="_blank" rel="noopener">Read full article on ${htmlEscape(site.name)} ↗</a></p>` : ""}`;
  const label = post.track === "journal" ? site.journal_label : site.eng_label;
  const pillCls = post.track === "journal" ? "pill-jrn" : "pill-eng";

  const cleanOrigin = origin.replace(/\/+$/, "");
  const isCustomCover = Boolean(post.cover_image);
  const ogImage = post.cover_image
    ? (post.cover_image.startsWith("/") ? `${cleanOrigin}${post.cover_image}` : post.cover_image)
    : `${cleanOrigin}/og.png`;
  const articlePath = `/b/${encodeURIComponent(site.slug)}/${encodeURIComponent(post.slug)}`;

  const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEscape(post.title)} — ${htmlEscape(site.name)}</title>
<meta name="description" content="${htmlEscape(post.excerpt || post.title)}">
<link rel="canonical" href="${htmlEscape(post.canonical_url)}">
<meta property="og:site_name" content="openAW — Open Access World">
<meta property="og:type" content="article">
<meta property="og:title" content="${htmlEscape(post.title)}">
<meta property="og:description" content="${htmlEscape(post.excerpt || post.title)}">
<meta property="og:url" content="${htmlEscape(post.hosted_url)}">
<meta property="og:image" content="${htmlEscape(ogImage)}">
<meta property="og:image:secure_url" content="${htmlEscape(ogImage)}">
${!isCustomCover ? `<meta property="og:image:type" content="image/png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">` : ""}
<meta property="og:image:alt" content="${htmlEscape(post.title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${htmlEscape(post.title)}">
<meta name="twitter:description" content="${htmlEscape(post.excerpt || post.title)}">
<meta name="twitter:image" content="${htmlEscape(ogImage)}">
<meta name="twitter:image:alt" content="${htmlEscape(post.title)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${READER_CSS}</style></head>
<body>
  <header class="top">
    <div class="brand"><a href="/b/${encodeURIComponent(site.slug)}">← ${htmlEscape(site.name)}</a></div>
    <div class="links">
      ${post.canonical_url && post.canonical_url !== post.hosted_url ? `<a class="pill" href="${htmlEscape(post.canonical_url)}" target="_blank" rel="noopener">Canonical Site ↗</a>` : ""}
      ${post.substack_url ? `<a class="pill pill-jrn" href="${htmlEscape(post.substack_url)}" target="_blank" rel="noopener">Read on Substack ↗</a>` : ""}
      <a class="pill" href="${htmlEscape(post.markdown_url)}">Download .md</a>
    </div>
  </header>
  <main class="wrap">
    <div class="hero">
      <div class="meta">
        <span class="pill ${pillCls}">${htmlEscape(label)}</span>
        <span>${htmlEscape((post.published_at || post.updated_at || "").slice(0, 10))}</span>
        <span>by ${htmlEscape(post.author)}</span>
        ${(post.tags || []).map((t) => `<span class="pill">#${htmlEscape(t)}</span>`).join("")}
      </div>
      <h1>${htmlEscape(post.title)}</h1>
      ${post.excerpt ? `<p>${htmlEscape(post.excerpt)}</p>` : ""}
      ${post.cover_image ? `<img class="cover-img" src="${htmlEscape(post.cover_image)}" alt="${htmlEscape(post.title)}">` : ""}
    </div>
    <article>${bodyHtml}</article>
    ${renderSubscribeCard(site, `post:${post.slug}`, articlePath)}
  </main>
</body></html>`;
  return new Response(req.method === "HEAD" ? null : doc, { status: 200, headers });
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

  // Legacy default Aitherium per-track RSS 2.0 feeds: /api/blogs/rss/(engineering|journal).xml
  const rssMatch = /^\/api\/blogs\/rss\/(engineering|journal)\.xml$/.exec(p);
  if (rssMatch && (m === "GET" || m === "HEAD")) {
    const track = rssMatch[1];
    const site = await getBlogSite(env, DEFAULT_SITE_SLUG);
    const rows = (await env.DB.prepare(
      `SELECT * FROM blog_posts WHERE site_slug = ? AND track = ? AND status = 'published'
       ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100`
    ).bind(DEFAULT_SITE_SLUG, track).all()).results || [];
    const xml = buildTrackRss(rows.map((r) => formatBlogRow(r, false, site, origin)), track, origin, site);
    return new Response(m === "HEAD" ? null : xml, {
      status: 200,
      headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300" }
    });
  }

  // Per-site RSS 2.0 feeds: /api/blogs/sites/:site/rss/(all|engineering|journal).xml
  const siteRssMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/rss\/(all|engineering|journal)\.xml$/.exec(p);
  if (siteRssMatch && (m === "GET" || m === "HEAD")) {
    const site = await getBlogSite(env, siteRssMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    const track = siteRssMatch[2];
    const rows = track === "all"
      ? ((await env.DB.prepare(
          `SELECT * FROM blog_posts WHERE site_slug = ? AND status = 'published'
           ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100`
        ).bind(site.slug).all()).results || [])
      : ((await env.DB.prepare(
          `SELECT * FROM blog_posts WHERE site_slug = ? AND track = ? AND status = 'published'
           ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100`
        ).bind(site.slug, track).all()).results || []);
    const xml = buildTrackRss(rows.map((r) => formatBlogRow(r, false, site, origin)), track, origin, site);
    return new Response(m === "HEAD" ? null : xml, {
      status: 200,
      headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300" }
    });
  }

  // Per-site JSON Feed 1.1: /api/blogs/sites/:site/feed.json (CORS-friendly for external websites!)
  const jsonFeedMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/feed\.json$/.exec(p);
  if (jsonFeedMatch && (m === "GET" || m === "HEAD")) {
    const site = await getBlogSite(env, jsonFeedMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    const track = normalizeBlogTrack(url.searchParams.get("track"));
    const rows = track
      ? ((await env.DB.prepare(
          `SELECT * FROM blog_posts WHERE site_slug = ? AND track = ? AND status = 'published'
           ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100`
        ).bind(site.slug, track).all()).results || [])
      : ((await env.DB.prepare(
          `SELECT * FROM blog_posts WHERE site_slug = ? AND status = 'published'
           ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100`
        ).bind(site.slug).all()).results || []);
    const feed = buildJsonFeed(rows.map((r) => formatBlogRow(r, true, site, origin)), site, origin);
    return new Response(m === "HEAD" ? null : JSON.stringify(feed, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/feed+json; charset=utf-8",
        "cache-control": "public, max-age=180",
        "access-control-allow-origin": "*"
      }
    });
  }

  // Per-site Markdown export: /api/blogs/sites/:site/posts/:slug.md
  const mdExpMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/posts\/([a-z0-9-]+)\.md$/.exec(p);
  if (mdExpMatch && (m === "GET" || m === "HEAD")) {
    const site = await getBlogSite(env, mdExpMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    const postSlug = slugifyBlog(mdExpMatch[2]);
    const dbKey = storageSlug(site.slug, postSlug);
    const row = await env.DB.prepare(
      "SELECT * FROM blog_posts WHERE (slug = ? OR (site_slug = ? AND post_slug = ?)) AND status = 'published' LIMIT 1"
    ).bind(dbKey, site.slug, postSlug).first();
    if (!row) return errorResponse(404, "not_found", "Published post not found");
    const post = formatBlogRow(row, true, site, origin);
    const md = renderMarkdownDownload(post, site);
    return new Response(m === "HEAD" ? null : md, {
      status: 200,
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${post.slug}.md"`,
        "access-control-allow-origin": "*"
      }
    });
  }

  // Public immutable media serve: GET /api/blogs/sites/:site/media/:id
  const mediaGetMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/media\/([a-z0-9_-]+)$/.exec(p);
  if (mediaGetMatch && (m === "GET" || m === "HEAD")) {
    const siteSlugParam = normalizeSiteSlug(mediaGetMatch[1]);
    const mediaId = mediaGetMatch[2];
    const row = await env.DB.prepare(
      "SELECT id, site_slug, filename, content_type, byte_size, data_b64 FROM blog_media WHERE id = ? AND site_slug = ? LIMIT 1"
    ).bind(mediaId, siteSlugParam).first();
    if (!row || !ALLOWED_MEDIA_TYPES.has(row.content_type)) {
      return errorResponse(404, "not_found", "Media asset not found");
    }
    let bytes;
    try {
      bytes = base64ToBytes(row.data_b64).bytes;
    } catch {
      return errorResponse(500, "corrupt_media", "Stored media could not be decoded");
    }
    return new Response(m === "HEAD" ? null : bytes, {
      status: 200,
      headers: {
        "content-type": row.content_type,
        "content-length": String(bytes.byteLength),
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "cross-origin",
        "content-security-policy": "default-src 'none'; sandbox"
      }
    });
  }

  // Public newsletter subscribe: POST /api/blogs/sites/:site/subscribe
  const subPostMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/subscribe$/.exec(p);
  if (subPostMatch && m === "POST") {
    const site = await getBlogSite(env, subPostMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    // Rate-limit friendly check when RL_WRITE binding is available
    if (env && env.RL_WRITE && typeof env.RL_WRITE.limit === "function") {
      try {
        const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "anon").split(",")[0].trim();
        const rl = await env.RL_WRITE.limit({ key: `blog_sub:${site.slug}:${ip}` });
        if (rl && rl.success === false) {
          return errorResponse(429, "rate_limited", "Too many subscription attempts. Please try again shortly.");
        }
      } catch {
        // Non-fatal in test/dev environments
      }
    }
    const ct = (req.headers.get("content-type") || "").toLowerCase();
    const wantsHtml = !ct.includes("application/json") && (req.headers.get("accept") || "").toLowerCase().includes("text/html");
    let rawEmail = "";
    let source = "web";
    let returnTo = `/b/${encodeURIComponent(site.slug)}`;
    if (ct.includes("application/json")) {
      const body = await readJson(req);
      rawEmail = body && body.email;
      source = String((body && body.source) || "api").trim().slice(0, 64) || "api";
    } else if (ct.includes("application/x-www-form-urlencoded")) {
      const rawText = await req.text();
      if (rawText.length > 8192) return errorResponse(413, "too_large", "Form body too large");
      const params = new URLSearchParams(rawText);
      rawEmail = params.get("email") || "";
      source = String(params.get("source") || "web").trim().slice(0, 64) || "web";
      const rt = String(params.get("return_to") || "").trim();
      if (rt.startsWith("/b/") && !rt.includes("//") && !rt.includes("\n")) returnTo = rt;
    } else {
      return errorResponse(415, "unsupported_media_type", "Send JSON or form-encoded email");
    }

    const email = sanitizeEmail(rawEmail);
    if (!email) {
      if (wantsHtml) {
        return renderReaderNoticePage({
          title: `Invalid Email — ${site.name}`,
          heading: "Please enter a valid email address",
          message: "We could not validate that email address. Go back and try again.",
          backHref: returnTo,
          backLabel: `← Back to ${site.name}`,
          status: 400
        });
      }
      return errorResponse(400, "invalid_email", "Please provide a valid email address.");
    }

    const now = new Date().toISOString();
    const existing = await env.DB.prepare(
      "SELECT id, status, unsubscribe_token FROM blog_subscribers WHERE site_slug = ? AND email = ? LIMIT 1"
    ).bind(site.slug, email).first();

    let alreadySubscribed = false;
    let resubscribed = false;
    let subId = "";
    if (existing) {
      subId = existing.id;
      if (existing.status === "active") {
        alreadySubscribed = true;
      } else {
        resubscribed = true;
        const newToken = randomHex(24);
        await env.DB.prepare(
          "UPDATE blog_subscribers SET status = 'active', source = ?, unsubscribe_token = ? WHERE id = ?"
        ).bind(source, newToken, existing.id).run();
      }
    } else {
      subId = `sub_${Date.now().toString(36)}_${randomHex(4)}`;
      const unsubToken = randomHex(24);
      await env.DB.prepare(
        `INSERT INTO blog_subscribers (id, site_slug, email, status, unsubscribe_token, source, created_at)
         VALUES (?, ?, ?, 'active', ?, ?, ?)`
      ).bind(subId, site.slug, email, unsubToken, source, now).run();
    }

    if (wantsHtml) {
      return renderReaderNoticePage({
        title: `Subscribed — ${site.name}`,
        heading: alreadySubscribed ? `You're already subscribed to ${site.name}` : `Subscribed to ${site.name}`,
        message: alreadySubscribed
          ? `${email} is already on the ${site.name} newsletter list.`
          : `${email} has been added to ${site.name}. You can unsubscribe in one click at any time.`,
        backHref: returnTo,
        backLabel: `← Back to ${site.name}`,
        status: 200
      });
    }

    return json({
      ok: true,
      subscribed: true,
      already_subscribed: alreadySubscribed,
      resubscribed,
      site: site.slug,
      subscriber: { id: subId, email, status: "active", source }
    }, existing ? 200 : 201);
  }

  // Public newsletter unsubscribe: GET /api/blogs/sites/:site/unsubscribe?token=...
  const unsubMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/unsubscribe$/.exec(p);
  if (unsubMatch && (m === "GET" || m === "HEAD")) {
    const site = await getBlogSite(env, unsubMatch[1]);
    if (!site) {
      return renderReaderNoticePage({
        title: "Publication not found",
        heading: "Publication not found",
        message: "This publication does not exist.",
        status: 404
      });
    }
    const token = String(url.searchParams.get("token") || "").trim();
    if (!token) {
      return renderReaderNoticePage({
        title: `Unsubscribe — ${site.name}`,
        heading: "Missing unsubscribe token",
        message: "Use the complete unsubscribe link from your email to opt out.",
        backHref: `/b/${encodeURIComponent(site.slug)}`,
        backLabel: `← Back to ${site.name}`,
        status: 400
      });
    }
    const row = await env.DB.prepare(
      "SELECT id, email, status FROM blog_subscribers WHERE site_slug = ? AND unsubscribe_token = ? LIMIT 1"
    ).bind(site.slug, token).first();
    if (!row) {
      return renderReaderNoticePage({
        title: `Invalid Link — ${site.name}`,
        heading: "Unsubscribe link not found",
        message: "This unsubscribe link is invalid or has already been replaced.",
        backHref: `/b/${encodeURIComponent(site.slug)}`,
        backLabel: `← Back to ${site.name}`,
        status: 404
      });
    }
    if (m === "GET" && row.status !== "unsubscribed") {
      await env.DB.prepare("UPDATE blog_subscribers SET status = 'unsubscribed' WHERE id = ?").bind(row.id).run();
    }
    const res = renderReaderNoticePage({
      title: `Unsubscribed — ${site.name}`,
      heading: `Unsubscribed from ${site.name}`,
      message: `${row.email} has been unsubscribed from ${site.name}. You will not receive further dispatches unless you subscribe again.`,
      backHref: `/b/${encodeURIComponent(site.slug)}`,
      backLabel: `← Return to ${site.name}`,
      status: 200
    });
    return m === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }

  const actor = await resolveBlogActor(req, env, deps);

  // ── Owner Webhook Deliveries & Test: /api/blogs/sites/:site/webhooks/* ──────
  const whDelivMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/webhooks\/deliveries$/.exec(p);
  if (whDelivMatch) {
    if (m !== "GET") return errorResponse(405, "method_not_allowed", "Use GET");
    const site = await getBlogSite(env, whDelivMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    if (!actor) return errorResponse(401, "auth_required", "Sign in to view webhook deliveries.");
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner permission required.");
    }
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 30) || 30));
    const rows = (await env.DB.prepare(
      `SELECT id, site_slug, post_slug, event, target_url, status_code, ok, duration_ms, response_snippet, created_at
       FROM blog_webhook_deliveries WHERE site_slug = ? ORDER BY created_at DESC LIMIT ?`
    ).bind(site.slug, limit).all()).results || [];
    return json({
      ok: true,
      site: site.slug,
      deliveries: rows.map((r) => ({ ...r, ok: Boolean(r.ok) }))
    });
  }

  const whTestMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/webhooks\/test$/.exec(p);
  if (whTestMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    let site = await getBlogSite(env, whTestMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    if (!actor) return errorResponse(401, "auth_required", "Sign in to test webhooks.");
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner permission required.");
    }
    const body = await readJson(req).catch(() => ({}));
    site = await ensureSiteWebhookSecret(env, site);
    const targets = [];
    if (body && body.target_url) {
      const safe = isSafePublicHttpsUrl(body.target_url);
      if (!safe) return errorResponse(400, "invalid_url", "target_url must be a public https:// URL.");
      targets.push(safe);
    } else {
      const targetMode = String((body && body.target) || "all").trim().toLowerCase();
      const pubUrl = isSafePublicHttpsUrl(site.publish_webhook_url);
      const socUrl = isSafePublicHttpsUrl(site.social_webhook_url);
      if ((targetMode === "publish" || targetMode === "all") && pubUrl) targets.push(pubUrl);
      if ((targetMode === "social" || targetMode === "all") && socUrl && !targets.includes(socUrl)) targets.push(socUrl);
    }
    if (!targets.length) {
      return errorResponse(400, "no_webhook_configured", "Configure a publish_webhook_url or social_webhook_url first (or pass target_url).");
    }
    const now = new Date().toISOString();
    const samplePost = formatBlogRow({
      slug: storageSlug(site.slug, "webhook-test-ping"),
      site_slug: site.slug,
      post_slug: "webhook-test-ping",
      title: `Webhook Test — ${site.name}`,
      excerpt: "Signed test delivery from openAW Dual-Blog Studio.",
      content_md: `# Webhook Test\n\nVerifying HMAC-SHA256 delivery for **${site.name}**.`,
      track: "engineering",
      track_pinned: 1,
      status: "published",
      published_at: now,
      tags_json: JSON.stringify(["webhook-test"]),
      author: actor.user.name || actor.user.login || "Owner",
      canonical_url: buildCanonicalPostUrl(site, "webhook-test-ping", origin),
      substack_sync: "skip",
      substack_url: "",
      cover_image: "",
      source: "webhook_test",
      created_by: actor.user.login || "owner",
      updated_by: actor.user.login || "owner",
      created_at: now,
      updated_at: now
    }, true, site, origin);

    const deliveries = [];
    for (const targetUrl of targets) {
      const rec = await deliverSignedWebhook(env, site, samplePost, origin, {
        targetUrl,
        event: "post.published",
        test: true
      });
      if (rec) deliveries.push(rec);
    }
    const allOk = deliveries.length > 0 && deliveries.every((d) => d.ok);
    return json({
      ok: allOk,
      site: site.slug,
      deliveries
    }, 200);
  }

  // ── Owner Subscribers API: /api/blogs/sites/:site/subscribers[/:id] ─────────
  const subListMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/subscribers$/.exec(p);
  if (subListMatch) {
    if (m !== "GET") return errorResponse(405, "method_not_allowed", "Use GET");
    const site = await getBlogSite(env, subListMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    if (!actor) return errorResponse(401, "auth_required", "Sign in to view subscribers.");
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner permission required.");
    }
    const format = String(url.searchParams.get("format") || "json").trim().toLowerCase();
    const statusParam = String(url.searchParams.get("status") || (format === "csv" ? "active" : "all")).trim().toLowerCase();
    const binds = [site.slug];
    let sql = "SELECT id, site_slug, email, status, unsubscribe_token, source, created_at FROM blog_subscribers WHERE site_slug = ?";
    if (statusParam === "active" || statusParam === "unsubscribed") {
      sql += " AND status = ?";
      binds.push(statusParam);
    }
    sql += " ORDER BY created_at DESC LIMIT 5000";
    const rows = (await env.DB.prepare(sql).bind(...binds).all()).results || [];

    if (format === "csv") {
      const lines = ["email,status,source,created_at"];
      for (const r of rows) {
        lines.push([csvCell(r.email), csvCell(r.status), csvCell(r.source), csvCell(r.created_at)].join(","));
      }
      return new Response(lines.join("\n") + "\n", {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${site.slug}-subscribers.csv"`,
          "cache-control": "no-store"
        }
      });
    }

    const activeCount = await countActiveSubscribers(env, site.slug);
    const base = origin.replace(/\/+$/, "");
    return json({
      ok: true,
      site: site.slug,
      active_count: activeCount,
      total: rows.length,
      subscribers: rows.map((r) => ({
        id: r.id,
        email: r.email,
        status: r.status,
        source: r.source,
        created_at: r.created_at,
        unsubscribe_token: r.unsubscribe_token,
        unsubscribe_url: `${base}/api/blogs/sites/${encodeURIComponent(site.slug)}/unsubscribe?token=${encodeURIComponent(r.unsubscribe_token)}`
      }))
    });
  }

  const subDelMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/subscribers\/([a-z0-9_-]+)$/.exec(p);
  if (subDelMatch) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE");
    const site = await getBlogSite(env, subDelMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    if (!actor) return errorResponse(401, "auth_required", "Sign in to manage subscribers.");
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner permission required.");
    }
    const subId = subDelMatch[2];
    const existing = await env.DB.prepare(
      "SELECT id FROM blog_subscribers WHERE id = ? AND site_slug = ? LIMIT 1"
    ).bind(subId, site.slug).first();
    if (!existing) return errorResponse(404, "not_found", "Subscriber not found");
    await env.DB.prepare("DELETE FROM blog_subscribers WHERE id = ? AND site_slug = ?").bind(subId, site.slug).run();
    return json({ ok: true, deleted: subId, site: site.slug });
  }

  // ── Owner Media Upload & List: /api/blogs/sites/:site/media ─────────────────
  const mediaListMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)\/media$/.exec(p);
  if (mediaListMatch) {
    const site = await getBlogSite(env, mediaListMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    if (!actor) return errorResponse(401, "auth_required", "Sign in to manage publication media.");
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner permission required.");
    }
    if (m === "GET") {
      const rows = (await env.DB.prepare(
        "SELECT id, site_slug, filename, content_type, byte_size, uploaded_by, created_at FROM blog_media WHERE site_slug = ? ORDER BY created_at DESC LIMIT 100"
      ).bind(site.slug).all()).results || [];
      return json({
        ok: true,
        site: site.slug,
        media: rows.map((r) => ({
          ...r,
          url: `/api/blogs/sites/${encodeURIComponent(site.slug)}/media/${encodeURIComponent(r.id)}`
        }))
      });
    }
    if (m === "POST") {
      const ctRaw = String(req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      let filename = "";
      let contentType = "";
      let cleanB64 = "";
      let byteSize = 0;

      if (ctRaw === "application/json") {
        // Read directly (do NOT use worker.js readJson which caps at 64 KB!)
        const rawText = await req.text();
        if (rawText.length > 1_200_000) {
          return errorResponse(413, "too_large", "Image payload exceeds 750 KB limit.");
        }
        let body;
        try {
          body = JSON.parse(rawText || "{}");
          if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not_obj");
        } catch {
          return errorResponse(400, "bad_json", "Body must be a JSON object with filename, content_type, data_b64.");
        }
        contentType = String(body.content_type || "").split(";")[0].trim().toLowerCase();
        if (!ALLOWED_MEDIA_TYPES.has(contentType)) {
          return errorResponse(400, "invalid_media_type", "Only image/png, image/jpeg, image/webp, and image/gif are allowed.");
        }
        let decoded;
        try {
          decoded = base64ToBytes(body.data_b64);
        } catch {
          return errorResponse(400, "invalid_base64", "data_b64 must be valid base64 image data.");
        }
        byteSize = decoded.bytes.byteLength;
        if (byteSize === 0) return errorResponse(400, "empty_media", "Image data cannot be empty.");
        if (byteSize > MAX_MEDIA_BYTES) {
          return errorResponse(413, "too_large", `Image is ${byteSize} bytes; maximum allowed size is ${MAX_MEDIA_BYTES} bytes (750 KB).`);
        }
        cleanB64 = decoded.cleanB64;
        filename = sanitizeMediaFilename(body.filename, contentType);
      } else if (ALLOWED_MEDIA_TYPES.has(ctRaw)) {
        contentType = ctRaw;
        const buf = new Uint8Array(await req.arrayBuffer());
        byteSize = buf.byteLength;
        if (byteSize === 0) return errorResponse(400, "empty_media", "Image body cannot be empty.");
        if (byteSize > MAX_MEDIA_BYTES) {
          return errorResponse(413, "too_large", `Image is ${byteSize} bytes; maximum allowed size is ${MAX_MEDIA_BYTES} bytes (750 KB).`);
        }
        cleanB64 = bytesToBase64(buf);
        filename = sanitizeMediaFilename(url.searchParams.get("filename") || req.headers.get("x-filename"), contentType);
      } else {
        return errorResponse(400, "invalid_media_type", "Only image/png, image/jpeg, image/webp, and image/gif are allowed (JSON or raw image body).");
      }

      const mediaId = `med_${Date.now().toString(36)}_${randomHex(6)}`;
      const now = new Date().toISOString();
      const uploadedBy = actor.user.login || "member";
      await env.DB.prepare(
        `INSERT INTO blog_media (id, site_slug, filename, content_type, byte_size, data_b64, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(mediaId, site.slug, filename, contentType, byteSize, cleanB64, uploadedBy, now).run();

      const relUrl = `/api/blogs/sites/${encodeURIComponent(site.slug)}/media/${encodeURIComponent(mediaId)}`;
      const base = origin.replace(/\/+$/, "");
      return json({
        ok: true,
        id: mediaId,
        site_slug: site.slug,
        filename,
        content_type: contentType,
        byte_size: byteSize,
        url: relUrl,
        absolute_url: `${base}${relUrl}`
      }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // ── Publication Management: /api/blogs/sites ────────────────────────────────

  if (p === "/api/blogs/sites" && m === "GET") {
    const rows = (await env.DB.prepare(
      "SELECT * FROM blog_sites ORDER BY CASE WHEN slug='aitherium' THEN 0 ELSE 1 END, updated_at DESC LIMIT 100"
    ).all()).results || [];
    const sites = [];
    for (const r of rows) {
      const mgr = await canManageSite(env, actor, r, isSiteAdmin);
      sites.push(formatSiteRow(r, origin, mgr));
    }
    return json({
      ok: true,
      viewer: actor ? { login: actor.user.login, name: actor.user.name || actor.user.login } : null,
      can_create_site: isWriteActor(actor),
      sites
    });
  }

  if (p === "/api/blogs/sites" && m === "POST") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in on openAW to create your own publication.");
    if (!isWriteActor(actor)) return errorResponse(403, "forbidden", "Token requires write scope to create a publication.");
    const body = await readJson(req);
    const name = String((body && body.name) || "").trim().slice(0, 120);
    if (!name) return errorResponse(400, "invalid", "Publication name is required.");
    const slug = normalizeSiteSlug((body && body.slug) || name);
    if (!slug || RESERVED_SITE_SLUGS.has(slug) || slug === DEFAULT_SITE_SLUG) {
      return errorResponse(400, "invalid_slug", `Slug '${slug}' is reserved. Pick another publication slug.`);
    }
    const exists = await env.DB.prepare("SELECT slug FROM blog_sites WHERE slug = ? LIMIT 1").bind(slug).first();
    if (exists) return errorResponse(409, "already_exists", `Publication '${slug}' already exists.`);

    const hostingRaw = String((body && body.hosting_mode) || "openaw_hosted").trim().toLowerCase();
    const hostingMode = VALID_HOSTING_MODES.has(hostingRaw) ? hostingRaw : "openaw_hosted";
    const websiteUrl = body && body.website_url ? isSafePublicHttpsUrl(body.website_url) : "";
    if (body && body.website_url && !websiteUrl) {
      return errorResponse(400, "invalid_url", "website_url must be a public https:// URL.");
    }
    const importRssUrl = body && body.import_rss_url ? isSafePublicHttpsUrl(body.import_rss_url) : "";
    if (body && body.import_rss_url && !importRssUrl) {
      return errorResponse(400, "invalid_url", "import_rss_url must be a public https:// URL.");
    }
    const substackUrl = body && body.substack_url ? isSafePublicHttpsUrl(body.substack_url) : "";
    if (body && body.substack_url && !substackUrl) {
      return errorResponse(400, "invalid_url", "substack_url must be a public https:// URL (e.g. https://you.substack.com).");
    }
    const webhookUrl = body && body.publish_webhook_url ? isSafePublicHttpsUrl(body.publish_webhook_url) : "";
    if (body && body.publish_webhook_url && !webhookUrl) {
      return errorResponse(400, "invalid_url", "publish_webhook_url must be a public https:// URL (private/loopback targets rejected).");
    }
    const socialWebhookUrl = body && body.social_webhook_url ? isSafePublicHttpsUrl(body.social_webhook_url) : "";
    if (body && body.social_webhook_url && !socialWebhookUrl) {
      return errorResponse(400, "invalid_url", "social_webhook_url must be a public https:// URL (private/loopback targets rejected).");
    }
    const customDomain = body && body.custom_domain ? sanitizeCustomDomain(body.custom_domain) : "";
    if (body && body.custom_domain && !customDomain) {
      return errorResponse(400, "invalid_domain", "custom_domain must be a valid public hostname (e.g. blog.yourdomain.com).");
    }
    let webhookSecret = generateWebhookSecret();
    if (body && body.webhook_secret) {
      const ws = String(body.webhook_secret).trim();
      if (ws.length < 16 || ws.length > 128) {
        return errorResponse(400, "invalid_secret", "webhook_secret must be 16–128 characters.");
      }
      webhookSecret = ws;
    }
    const subTrackRaw = String((body && body.substack_track) || "journal").trim().toLowerCase();
    const substackTrack = VALID_SUBSTACK_TRACKS.has(subTrackRaw) ? subTrackRaw : "journal";
    const description = String((body && body.description) || "").trim().slice(0, 400);
    const engLabel = String((body && body.eng_label) || "Engineering").trim().slice(0, 40) || "Engineering";
    const journalLabel = String((body && body.journal_label) || "Journal").trim().slice(0, 40) || "Journal";
    const githubRepo = String((body && body.github_repo) || "").trim().replace(/[^a-zA-Z0-9._/-]/g, "").slice(0, 120);
    const projectSlug = body && body.project_slug ? normalizeSiteSlug(body.project_slug) : "";
    const now = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO blog_sites
       (slug, owner_id, owner_login, project_slug, name, description, hosting_mode, website_url, import_rss_url,
        substack_url, substack_track, eng_label, journal_label, publish_webhook_url, github_repo, webhook_secret, custom_domain, social_webhook_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      slug, actor.user.id, actor.user.login || "member", projectSlug, name, description, hostingMode,
      websiteUrl, importRssUrl, substackUrl, substackTrack, engLabel, journalLabel, webhookUrl, githubRepo, webhookSecret, customDomain, socialWebhookUrl, now, now
    ).run();

    const created = await getBlogSite(env, slug);
    return json({ ok: true, site: formatSiteRow(created, origin, true) }, 201);
  }

  const siteItemMatch = /^\/api\/blogs\/sites\/([a-z0-9-]+)$/.exec(p);
  if (siteItemMatch) {
    let site = await getBlogSite(env, siteItemMatch[1]);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    const canManage = await canManageSite(env, actor, site, isSiteAdmin);
    if (m === "GET") {
      if (canManage) site = await ensureSiteWebhookSecret(env, site);
      const subscriberCount = canManage ? await countActiveSubscribers(env, site.slug) : undefined;
      return json({
        ok: true,
        site: formatSiteRow(site, origin, canManage),
        ...(canManage ? { subscriber_count: subscriberCount } : {})
      });
    }
    if (m === "PATCH") {
      if (!actor) return errorResponse(401, "auth_required", "Sign in to configure this publication.");
      if (!canManage) return errorResponse(403, "forbidden", "Only the publication owner or project leads can configure this site.");
      const body = await readJson(req);
      const name = body && body.name !== undefined ? (String(body.name).trim().slice(0, 120) || site.name) : site.name;
      const description = body && body.description !== undefined ? String(body.description).trim().slice(0, 400) : site.description;
      let hostingMode = site.hosting_mode;
      if (body && body.hosting_mode !== undefined) {
        const hm = String(body.hosting_mode).trim().toLowerCase();
        if (!VALID_HOSTING_MODES.has(hm)) return errorResponse(400, "invalid", "hosting_mode must be openaw_hosted, external_website, or hybrid.");
        hostingMode = hm;
      }
      let websiteUrl = site.website_url;
      if (body && body.website_url !== undefined) {
        websiteUrl = body.website_url ? isSafePublicHttpsUrl(body.website_url) : "";
        if (body.website_url && !websiteUrl) return errorResponse(400, "invalid_url", "website_url must be a public https:// URL.");
      }
      let importRssUrl = site.import_rss_url;
      if (body && body.import_rss_url !== undefined) {
        importRssUrl = body.import_rss_url ? isSafePublicHttpsUrl(body.import_rss_url) : "";
        if (body.import_rss_url && !importRssUrl) return errorResponse(400, "invalid_url", "import_rss_url must be a public https:// URL.");
      }
      let substackUrl = site.substack_url;
      if (body && body.substack_url !== undefined) {
        substackUrl = body.substack_url ? isSafePublicHttpsUrl(body.substack_url) : "";
        if (body.substack_url && !substackUrl) return errorResponse(400, "invalid_url", "substack_url must be a public https:// URL.");
      }
      let webhookUrl = site.publish_webhook_url;
      if (body && body.publish_webhook_url !== undefined) {
        webhookUrl = body.publish_webhook_url ? isSafePublicHttpsUrl(body.publish_webhook_url) : "";
        if (body.publish_webhook_url && !webhookUrl) return errorResponse(400, "invalid_url", "publish_webhook_url must be a public https:// URL.");
      }
      let socialWebhookUrl = site.social_webhook_url || "";
      if (body && body.social_webhook_url !== undefined) {
        socialWebhookUrl = body.social_webhook_url ? isSafePublicHttpsUrl(body.social_webhook_url) : "";
        if (body.social_webhook_url && !socialWebhookUrl) return errorResponse(400, "invalid_url", "social_webhook_url must be a public https:// URL.");
      }
      let customDomain = site.custom_domain || "";
      if (body && body.custom_domain !== undefined) {
        customDomain = body.custom_domain ? sanitizeCustomDomain(body.custom_domain) : "";
        if (body.custom_domain && !customDomain) return errorResponse(400, "invalid_domain", "custom_domain must be a valid public hostname.");
      }
      let webhookSecret = site.webhook_secret || generateWebhookSecret();
      if (body && body.rotate_webhook_secret) {
        webhookSecret = generateWebhookSecret();
      } else if (body && body.webhook_secret !== undefined && String(body.webhook_secret).trim() !== "") {
        const ws = String(body.webhook_secret).trim();
        if (ws.length < 16 || ws.length > 128) return errorResponse(400, "invalid_secret", "webhook_secret must be 16–128 characters.");
        webhookSecret = ws;
      }
      let substackTrack = site.substack_track;
      if (body && body.substack_track !== undefined) {
        const st = String(body.substack_track).trim().toLowerCase();
        if (!VALID_SUBSTACK_TRACKS.has(st)) return errorResponse(400, "invalid", "substack_track must be journal, engineering, both, or none.");
        substackTrack = st;
      }
      const engLabel = body && body.eng_label !== undefined ? (String(body.eng_label).trim().slice(0, 40) || "Engineering") : site.eng_label;
      const journalLabel = body && body.journal_label !== undefined ? (String(body.journal_label).trim().slice(0, 40) || "Journal") : site.journal_label;
      const githubRepo = body && body.github_repo !== undefined ? String(body.github_repo).trim().replace(/[^a-zA-Z0-9._/-]/g, "").slice(0, 120) : site.github_repo;
      const now = new Date().toISOString();

      await env.DB.prepare(
        `UPDATE blog_sites
         SET name = ?, description = ?, hosting_mode = ?, website_url = ?, import_rss_url = ?,
             substack_url = ?, substack_track = ?, eng_label = ?, journal_label = ?,
             publish_webhook_url = ?, github_repo = ?, webhook_secret = ?, custom_domain = ?, social_webhook_url = ?, updated_at = ?
         WHERE slug = ?`
      ).bind(
        name, description, hostingMode, websiteUrl, importRssUrl, substackUrl, substackTrack,
        engLabel, journalLabel, webhookUrl, githubRepo, webhookSecret, customDomain, socialWebhookUrl, now, site.slug
      ).run();
      const updated = await getBlogSite(env, site.slug);
      return json({ ok: true, site: formatSiteRow(updated, origin, true) });
    }
    if (m === "DELETE") {
      if (!actor) return errorResponse(401, "auth_required", "Sign in to delete a publication.");
      if (site.slug === DEFAULT_SITE_SLUG) return errorResponse(403, "forbidden", "Cannot delete default platform publication.");
      if (!canManage) return errorResponse(403, "forbidden", "Owner permission required.");
      await env.DB.prepare("DELETE FROM blog_posts WHERE site_slug = ?").bind(site.slug).run();
      await env.DB.prepare("DELETE FROM blog_subscribers WHERE site_slug = ?").bind(site.slug).run();
      await env.DB.prepare("DELETE FROM blog_media WHERE site_slug = ?").bind(site.slug).run();
      await env.DB.prepare("DELETE FROM blog_webhook_deliveries WHERE site_slug = ?").bind(site.slug).run();
      await env.DB.prepare("DELETE FROM blog_sites WHERE slug = ?").bind(site.slug).run();
      return json({ ok: true, deleted: site.slug });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PATCH, or DELETE");
  }

  // Resolve target publication for /api/blogs, /api/blogs/sync, /api/blogs/:slug
  const querySiteSlug = normalizeSiteSlug(url.searchParams.get("site") || DEFAULT_SITE_SLUG);

  // POST /api/blogs/sync
  if (p === "/api/blogs/sync" && m === "POST") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in to sync publication feeds.");
    const body = await readJson(req).catch(() => ({}));
    const targetSlug = normalizeSiteSlug((body && body.site) || querySiteSlug);
    const site = await getBlogSite(env, targetSlug);
    if (!site) return errorResponse(404, "not_found", "Publication not found");
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner or admin permission required to sync blog feeds.");
    }
    const result = await syncLiveBlogs(env, actor.user.login || "owner", {
      siteSlug: site.slug,
      feedUrl: sanitizeHttpsUrl(body && body.feed_url) || undefined,
      substackArchiveUrl: sanitizeHttpsUrl(body && body.substack_archive_url) || undefined
    });
    return json(result, 200);
  }

  // GET /api/blogs
  if (p === "/api/blogs" && m === "GET") {
    const site = await getBlogSite(env, querySiteSlug);
    if (!site) return errorResponse(404, "not_found", `Publication '${querySiteSlug}' not found`);
    const canManage = await canManageSite(env, actor, site, isSiteAdmin);
    const includeDrafts = canManage && url.searchParams.get("include_drafts") !== "0";
    const trackFilter = normalizeBlogTrack(url.searchParams.get("track"));
    const statusFilter = (url.searchParams.get("status") || "").trim().toLowerCase();
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 100) || 100));

    const where = ["site_slug = ?"];
    const binds = [site.slug];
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
      where.push("(LOWER(title) LIKE ? OR LOWER(excerpt) LIKE ? OR LOWER(tags_json) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(post_slug) LIKE ?)");
      const like = `%${q}%`;
      binds.push(like, like, like, like, like);
    }
    const whereSql = `WHERE ${where.join(" AND ")}`;
    const rows = (await env.DB.prepare(
      `SELECT * FROM blog_posts ${whereSql}
       ORDER BY CASE status WHEN 'draft' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                COALESCE(NULLIF(published_at, ''), updated_at) DESC
       LIMIT ?`
    ).bind(...binds, limit).all()).results || [];

    const counts = await computeCounts(env, site.slug, includeDrafts);
    const lastSync = await env.DB.prepare(
      "SELECT * FROM blog_sync_runs WHERE site_slug = ? ORDER BY ran_at DESC LIMIT 1"
    ).bind(site.slug).first();
    const siteForResp = canManage ? await ensureSiteWebhookSecret(env, site) : site;
    const formattedSite = formatSiteRow(siteForResp, origin, canManage);

    return json({
      ok: true,
      site: formattedSite,
      can_manage: canManage,
      can_create_site: isWriteActor(actor),
      viewer: actor ? { login: actor.user.login, name: actor.user.name || actor.user.login } : null,
      counts,
      tracks: {
        engineering: { ...BLOG_TRACK_INFO.engineering, label: site.eng_label || "Engineering" },
        journal: { ...BLOG_TRACK_INFO.journal, label: site.journal_label || "Journal" }
      },
      feeds: {
        all: site.import_rss_url || formattedSite.urls.rss_all,
        engineering: site.slug === DEFAULT_SITE_SLUG ? DEFAULT_VEIL_ENG_FEED : formattedSite.urls.rss_engineering,
        journal: site.slug === DEFAULT_SITE_SLUG ? DEFAULT_VEIL_JOURNAL_FEED : formattedSite.urls.rss_journal,
        openaw_engineering: formattedSite.urls.rss_engineering,
        openaw_journal: formattedSite.urls.rss_journal,
        json_feed: formattedSite.urls.json_feed,
        hosted_blog: formattedSite.urls.hosted_blog,
        substack: site.substack_url || "",
        substack_import_rss: formattedSite.urls.substack_import_rss
      },
      last_sync: lastSync || null,
      posts: rows.map((r) => formatBlogRow(r, false, site, origin))
    });
  }

  // POST /api/blogs (create or upsert post in caller's publication)
  if (p === "/api/blogs" && m === "POST") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in to create blog posts.");
    const body = await readJson(req);
    const targetSiteSlug = normalizeSiteSlug((body && body.site) || querySiteSlug);
    const site = await getBlogSite(env, targetSiteSlug);
    if (!site) return errorResponse(404, "not_found", `Publication '${targetSiteSlug}' not found. Create it first via POST /api/blogs/sites.`);
    if (!(await canManageSite(env, actor, site, isSiteAdmin))) {
      return errorResponse(403, "forbidden", "Publication owner or admin permission required to manage blogs.");
    }
    const title = String((body && body.title) || "").trim().slice(0, 220);
    if (!title) return errorResponse(400, "invalid", "title is required");
    const pSlug = slugifyBlog((body && body.slug) || title);
    const dbKey = storageSlug(site.slug, pSlug);
    const tags = sanitizeTags(body && body.tags);
    const explicitTrack = normalizeBlogTrack(body && body.track);
    const track = explicitTrack || resolveBlogTrack({ tags, title });
    const statusRaw = String((body && body.status) || "draft").trim().toLowerCase();
    const status = VALID_BLOG_STATUSES.has(statusRaw) ? statusRaw : "draft";
    const excerpt = String((body && body.excerpt) || "").trim().slice(0, 600);
    const contentMd = String((body && body.content_md) || "").slice(0, 200000);
    const author = String((body && body.author) || actor.user.name || actor.user.login || "Author").trim().slice(0, 80);
    const publishedAt = String((body && body.published_at) || (status === "published" ? new Date().toISOString() : "")).trim().slice(0, 40);
    const canonicalUrl = sanitizeHttpsUrl(body && body.canonical_url) || buildCanonicalPostUrl(site, pSlug, origin);
    const substackUrl = sanitizeHttpsUrl(body && body.substack_url);
    const coverImage = body && body.cover_image ? sanitizeCoverImage(body.cover_image) : "";
    const rawSync = String((body && body.substack_sync) || "").trim().toLowerCase();
    const substackSync = substackUrl
      ? "synced"
      : VALID_SUBSTACK_MODES.has(rawSync)
        ? rawSync
        : defaultSubstackSyncFor(track, site);
    const now = new Date().toISOString();
    const login = actor.user.login || "member";

    const existing = await env.DB.prepare("SELECT slug FROM blog_posts WHERE slug = ?").bind(dbKey).first();
    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts
         SET site_slug = ?, post_slug = ?, title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = ?, status = ?,
             published_at = ?, tags_json = ?, author = ?, canonical_url = ?,
             substack_sync = ?, substack_url = ?, cover_image = ?, updated_by = ?, updated_at = ?
         WHERE slug = ?`
      ).bind(
        site.slug, pSlug, title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status,
        publishedAt, JSON.stringify(tags), author, canonicalUrl,
        substackSync, substackUrl, coverImage, login, now, dbKey
      ).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, site_slug, post_slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author,
          canonical_url, substack_sync, substack_url, cover_image, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'openaw', ?, ?, ?, ?)`
      ).bind(
        dbKey, site.slug, pSlug, title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status,
        publishedAt, JSON.stringify(tags), author, canonicalUrl,
        substackSync, substackUrl, coverImage, login, login, now, now
      ).run();
    }

    const saved = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(dbKey).first();
    const formatted = formatBlogRow(saved, true, site, origin);
    const deliveries = status === "published" ? await firePublishWebhook(env, ctx, site, formatted, origin) : [];
    return json({ ok: true, created: !existing, post: formatted, ...(deliveries.length ? { webhook_deliveries: deliveries } : {}) }, existing ? 200 : 201);
  }

  // Single post routes: /api/blogs/:slug(?site=...)
  const slugMatch = /^\/api\/blogs\/([a-z0-9][a-z0-9-]{0,95})$/.exec(p);
  if (!slugMatch) return errorResponse(404, "not_found", "Unknown /api/blogs route");
  const pSlug = slugMatch[1];
  const site = await getBlogSite(env, querySiteSlug);
  if (!site) return errorResponse(404, "not_found", "Publication not found");
  const canManage = await canManageSite(env, actor, site, isSiteAdmin);
  const dbKey = storageSlug(site.slug, pSlug);

  if (m === "GET") {
    const row = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ? OR (site_slug = ? AND post_slug = ?) LIMIT 1")
      .bind(dbKey, site.slug, pSlug).first();
    if (!row) return errorResponse(404, "not_found", "Blog post not found");
    if (row.status !== "published" && !canManage) {
      return errorResponse(403, "forbidden", "Draft posts require publication owner or admin access");
    }
    return json({ ok: true, post: formatBlogRow(row, true, site, origin) });
  }

  if (m === "PATCH") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in to update blog posts");
    if (!canManage) return errorResponse(403, "forbidden", "Publication owner or admin permission required to manage blogs");
    const existing = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ? OR (site_slug = ? AND post_slug = ?) LIMIT 1")
      .bind(dbKey, site.slug, pSlug).first();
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
      ? (sanitizeHttpsUrl(body.canonical_url) || buildCanonicalPostUrl(site, displayPostSlug(existing), origin))
      : existing.canonical_url;

    const substackUrl = body && body.substack_url !== undefined
      ? sanitizeHttpsUrl(body.substack_url)
      : existing.substack_url;

    const coverImage = body && body.cover_image !== undefined
      ? sanitizeCoverImage(body.cover_image)
      : (existing.cover_image || "");

    let substackSync = existing.substack_sync;
    if (body && body.substack_sync !== undefined) {
      const sm = String(body.substack_sync).trim().toLowerCase();
      if (!VALID_SUBSTACK_MODES.has(sm)) return errorResponse(400, "invalid", "invalid substack_sync mode");
      substackSync = sm;
    } else if (substackUrl) {
      substackSync = "synced";
    } else if (trackChanged) {
      substackSync = defaultSubstackSyncFor(track, site);
    }

    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE blog_posts
       SET title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = ?, status = ?,
           published_at = ?, tags_json = ?, author = ?, canonical_url = ?,
           substack_sync = ?, substack_url = ?, cover_image = ?, updated_by = ?, updated_at = ?
       WHERE slug = ?`
    ).bind(
      title, excerpt, contentMd, track, trackPinned, status,
      publishedAt, JSON.stringify(tags), author, canonicalUrl,
      substackSync, substackUrl, coverImage, actor.user.login || "member", now, existing.slug
    ).run();

    const updated = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(existing.slug).first();
    const formatted = formatBlogRow(updated, true, site, origin);
    const deliveries = status === "published" ? await firePublishWebhook(env, ctx, site, formatted, origin) : [];
    return json({ ok: true, post: formatted, ...(deliveries.length ? { webhook_deliveries: deliveries } : {}) });
  }

  if (m === "DELETE") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in to delete blog posts");
    if (!canManage) return errorResponse(403, "forbidden", "Publication owner or admin permission required to manage blogs");
    const existing = await env.DB.prepare("SELECT slug FROM blog_posts WHERE slug = ? OR (site_slug = ? AND post_slug = ?) LIMIT 1")
      .bind(dbKey, site.slug, pSlug).first();
    if (!existing) return errorResponse(404, "not_found", "Blog post not found");
    await env.DB.prepare("DELETE FROM blog_posts WHERE slug = ?").bind(existing.slug).run();
    return json({ ok: true, deleted: pSlug, site: site.slug });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed");
}

export const BLOGS_MCP_TOOLS = [
  {
    name: "blog_list_sites",
    description: "List all Dual-Blog publications on openAW (including hosted URLs /b/<slug>, Substack import RSS feeds, and JSON Feed URLs).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "blog_create_site",
    description: "Create a new self-serve Dual-Blog publication for yourself or your org on openAW (hosted free at /b/<slug>, or connected to your own website + Substack).",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        slug: { type: "string", description: "URL slug (hosted at https://www.openaw.org/b/<slug>)." },
        name: { type: "string", description: "Publication display name." },
        description: { type: "string" },
        project_slug: { type: "string", description: "Optional openAW project/Space slug to share edit rights with." },
        hosting_mode: { type: "string", enum: ["openaw_hosted", "external_website", "hybrid"] },
        website_url: { type: "string", description: "Optional custom website URL (https://...)." },
        import_rss_url: { type: "string", description: "Optional existing RSS feed URL to import posts from." },
        substack_url: { type: "string", description: "Optional Substack publication URL (https://you.substack.com)." },
        substack_track: { type: "string", enum: ["journal", "engineering", "both", "none"] },
        eng_label: { type: "string" },
        journal_label: { type: "string" },
        custom_domain: { type: "string", description: "Optional custom hostname (e.g. blog.yourdomain.com)." },
        publish_webhook_url: { type: "string", description: "Optional HTTPS deploy/writeback webhook signed with HMAC-SHA256." },
        social_webhook_url: { type: "string", description: "Optional HTTPS social fanout webhook signed with HMAC-SHA256." },
        github_repo: { type: "string", description: "Optional GitHub repo (owner/repo) for Markdown writeback." }
      }
    }
  },
  {
    name: "blog_configure_site",
    description: "Update hosting mode, custom website/domain, Substack URL/track, RSS import URL, signed webhooks, or GitHub writeback repo on a publication you own.",
    inputSchema: {
      type: "object",
      required: ["site"],
      properties: {
        site: { type: "string", description: "Publication slug." },
        name: { type: "string" },
        description: { type: "string" },
        hosting_mode: { type: "string", enum: ["openaw_hosted", "external_website", "hybrid"] },
        website_url: { type: "string" },
        custom_domain: { type: "string" },
        import_rss_url: { type: "string" },
        substack_url: { type: "string" },
        substack_track: { type: "string", enum: ["journal", "engineering", "both", "none"] },
        eng_label: { type: "string" },
        journal_label: { type: "string" },
        publish_webhook_url: { type: "string" },
        social_webhook_url: { type: "string" },
        github_repo: { type: "string" },
        rotate_webhook_secret: { type: "boolean" }
      }
    }
  },
  {
    name: "blog_list",
    description: "List managed posts across Engineering and Journal (Substack-synced) tracks for a publication (default 'aitherium').",
    inputSchema: {
      type: "object",
      properties: {
        site: { type: "string", description: "Publication slug (default 'aitherium')." },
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
      properties: {
        site: { type: "string", description: "Publication slug (default 'aitherium')." },
        slug: { type: "string" }
      }
    }
  },
  {
    name: "blog_upsert",
    description: "Create or update a blog post in either the engineering or journal (Substack) track of a publication you own.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        site: { type: "string", description: "Publication slug (default 'aitherium')." },
        slug: { type: "string" },
        title: { type: "string" },
        excerpt: { type: "string" },
        content_md: { type: "string" },
        track: { type: "string", enum: ["engineering", "journal"] },
        status: { type: "string", enum: ["draft", "scheduled", "published"] },
        published_at: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        cover_image: { type: "string", description: "Optional cover image URL (/api/blogs/sites/<site>/media/<id> or https://...)." },
        substack_sync: { type: "string", enum: ["auto", "skip", "synced"] }
      }
    }
  },
  {
    name: "blog_set_track",
    description: "Flip a blog post between engineering and journal tracks.",
    inputSchema: {
      type: "object",
      required: ["slug", "track"],
      properties: {
        site: { type: "string", description: "Publication slug (default 'aitherium')." },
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
        site: { type: "string", description: "Publication slug (default 'aitherium')." },
        slug: { type: "string" },
        status: { type: "string", enum: ["draft", "scheduled", "published"] },
        published_at: { type: "string" }
      }
    }
  },
  {
    name: "blog_sync_feeds",
    description: "Sync a publication's configured RSS feed and Substack archive into openAW Dual-Blog Studio.",
    inputSchema: {
      type: "object",
      properties: {
        site: { type: "string", description: "Publication slug (default 'aitherium')." },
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
  const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
  const actor = user ? { user, scope: user.scopes || "read write", via: "token" } : null;

  if (name === "blog_list_sites") {
    const rows = (await env.DB.prepare("SELECT * FROM blog_sites ORDER BY CASE WHEN slug='aitherium' THEN 0 ELSE 1 END, updated_at DESC LIMIT 100").all()).results || [];
    const sites = [];
    for (const r of rows) sites.push(formatSiteRow(r, origin, await canManageSite(env, actor, r, isSiteAdmin)));
    return { ok: true, sites };
  }

  if (name === "blog_create_site" || name === "blog_configure_site") {
    if (typeof need === "function") need("write");
    const method = name === "blog_create_site" ? "POST" : "PATCH";
    const targetPath = name === "blog_create_site"
      ? "/api/blogs/sites"
      : `/api/blogs/sites/${encodeURIComponent(normalizeSiteSlug(a.site))}`;
    const res = await handleBlogsRoute(
      { method, headers: new Headers() },
      env,
      null,
      new URL(`https://openaw.local${targetPath}`),
      {
        json: (data, status = 200) => ({ __status: status, data }),
        errorResponse: (status, code, message) => ({ __status: status, error: { code, message } }),
        readJson: async () => a,
        sessionUser: async () => user || null,
        tokenUser: async () => user || null,
        isSiteAdmin,
        appOrigin: () => origin
      }
    );
    if (res && res.error) throw new ToolError(res.error.message || res.error.code);
    return res && res.data;
  }

  const siteSlug = normalizeSiteSlug(a.site || DEFAULT_SITE_SLUG);
  const site = await getBlogSite(env, siteSlug);
  if (!site) throw new ToolError(`Publication '${siteSlug}' not found`);
  const canManage = await canManageSite(env, actor, site, isSiteAdmin);

  if (name === "blog_list") {
    const track = normalizeBlogTrack(a.track);
    const status = typeof a.status === "string" && VALID_BLOG_STATUSES.has(a.status) ? a.status : null;
    const q = String(a.q || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(200, Number(a.limit || 50) || 50));
    const where = ["site_slug = ?"];
    const binds = [site.slug];
    if (!canManage) where.push("status = 'published'");
    else if (status) { where.push("status = ?"); binds.push(status); }
    if (track) { where.push("track = ?"); binds.push(track); }
    if (q) {
      where.push("(LOWER(title) LIKE ? OR LOWER(excerpt) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(post_slug) LIKE ?)");
      const like = `%${q}%`;
      binds.push(like, like, like, like);
    }
    const whereSql = `WHERE ${where.join(" AND ")}`;
    const rows = (await env.DB.prepare(
      `SELECT * FROM blog_posts ${whereSql} ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT ?`
    ).bind(...binds, limit).all()).results || [];
    const counts = await computeCounts(env, site.slug, canManage);
    return { site: formatSiteRow(site, origin, canManage), counts, posts: rows.map((r) => formatBlogRow(r, false, site, origin)) };
  }

  if (name === "blog_get") {
    const pSlug = slugifyBlog(a.slug);
    const dbKey = storageSlug(site.slug, pSlug);
    const row = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ? OR (site_slug = ? AND post_slug = ?) LIMIT 1")
      .bind(dbKey, site.slug, pSlug).first();
    if (!row) throw new ToolError("Blog post not found");
    if (row.status !== "published" && !canManage) throw new ToolError("Publication owner or admin access required for drafts");
    return formatBlogRow(row, true, site, origin);
  }

  if (name === "blog_upsert" || name === "blog_set_track" || name === "blog_schedule" || name === "blog_sync_feeds") {
    if (typeof need === "function") need("write");
    if (!canManage) throw new ToolError("Publication owner or admin access required to manage blogs");
  }

  if (name === "blog_sync_feeds") {
    return syncLiveBlogs(env, (user && user.login) || "mcp", {
      siteSlug: site.slug,
      feedUrl: sanitizeHttpsUrl(a.feed_url) || undefined,
      substackArchiveUrl: sanitizeHttpsUrl(a.substack_archive_url) || undefined
    });
  }

  if (name === "blog_set_track") {
    const pSlug = slugifyBlog(a.slug);
    const dbKey = storageSlug(site.slug, pSlug);
    const track = normalizeBlogTrack(a.track);
    if (!track) throw new ToolError("track must be 'engineering' or 'journal'");
    const existing = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ? OR (site_slug = ? AND post_slug = ?) LIMIT 1")
      .bind(dbKey, site.slug, pSlug).first();
    if (!existing) throw new ToolError("Blog post not found");
    const nextSync = existing.substack_url ? "synced" : defaultSubstackSyncFor(track, site);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE blog_posts SET track = ?, track_pinned = 1, substack_sync = ?, updated_by = ?, updated_at = ? WHERE slug = ?"
    ).bind(track, nextSync, user.login || "mcp", now, existing.slug).run();
    const updated = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(existing.slug).first();
    return formatBlogRow(updated, false, site, origin);
  }

  if (name === "blog_schedule") {
    const pSlug = slugifyBlog(a.slug);
    const dbKey = storageSlug(site.slug, pSlug);
    const st = String(a.status || "").trim().toLowerCase();
    if (!VALID_BLOG_STATUSES.has(st)) throw new ToolError("invalid status");
    const existing = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ? OR (site_slug = ? AND post_slug = ?) LIMIT 1")
      .bind(dbKey, site.slug, pSlug).first();
    if (!existing) throw new ToolError("Blog post not found");
    const pub = a.published_at !== undefined ? String(a.published_at || "").trim() : (st === "published" && !existing.published_at ? new Date().toISOString() : existing.published_at);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE blog_posts SET status = ?, published_at = ?, updated_by = ?, updated_at = ? WHERE slug = ?"
    ).bind(st, pub, user.login || "mcp", now, existing.slug).run();
    const updated = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(existing.slug).first();
    const formatted = formatBlogRow(updated, true, site, origin);
    if (st === "published") await firePublishWebhook(env, null, site, formatted, origin);
    return formatBlogRow(updated, false, site, origin);
  }

  if (name === "blog_upsert") {
    const title = String(a.title || "").trim().slice(0, 220);
    if (!title) throw new ToolError("title is required");
    const pSlug = slugifyBlog(a.slug || title);
    const dbKey = storageSlug(site.slug, pSlug);
    const tags = sanitizeTags(a.tags);
    const explicitTrack = normalizeBlogTrack(a.track);
    const track = explicitTrack || resolveBlogTrack({ tags, title });
    const status = VALID_BLOG_STATUSES.has(String(a.status || "draft").toLowerCase()) ? String(a.status || "draft").toLowerCase() : "draft";
    const excerpt = String(a.excerpt || "").trim().slice(0, 600);
    const contentMd = String(a.content_md || "").slice(0, 200000);
    const coverImage = a.cover_image ? sanitizeCoverImage(a.cover_image) : "";
    const pub = String(a.published_at || (status === "published" ? new Date().toISOString() : "")).trim();
    const syncMode = VALID_SUBSTACK_MODES.has(String(a.substack_sync || "").toLowerCase())
      ? String(a.substack_sync).toLowerCase()
      : defaultSubstackSyncFor(track, site);
    const now = new Date().toISOString();
    const login = user.login || "mcp";
    const canonical = buildCanonicalPostUrl(site, pSlug, origin);
    const existing = await env.DB.prepare("SELECT slug FROM blog_posts WHERE slug = ?").bind(dbKey).first();
    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts SET site_slug = ?, post_slug = ?, title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = ?, status = ?,
         published_at = ?, tags_json = ?, substack_sync = ?, cover_image = ?, updated_by = ?, updated_at = ? WHERE slug = ?`
      ).bind(site.slug, pSlug, title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status, pub, JSON.stringify(tags), syncMode, coverImage, login, now, dbKey).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, site_slug, post_slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author,
          canonical_url, substack_sync, substack_url, cover_image, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 'openaw', ?, ?, ?, ?)`
      ).bind(
        dbKey, site.slug, pSlug, title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status, pub, JSON.stringify(tags),
        user.name || login, canonical, syncMode, coverImage, login, login, now, now
      ).run();
    }
    const saved = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(dbKey).first();
    const formatted = formatBlogRow(saved, true, site, origin);
    const deliveries = status === "published" ? await firePublishWebhook(env, null, site, formatted, origin) : [];
    return {
      ok: true,
      origin,
      site: formatSiteRow(site, origin, true),
      post: formatted,
      ...(deliveries.length ? { webhook_deliveries: deliveries } : {})
    };
  }

  return null;
}

export const BLOGS_OPENAPI_PATHS = {
  "/api/blogs": {
    get: { summary: "List Engineering and Journal blog posts for a publication (?site=<slug>, default aitherium)" },
    post: { summary: "Create or update a blog post in either track of your publication" }
  },
  "/api/blogs/sites": {
    get: { summary: "List all Dual-Blog publications on openAW with hosted URLs, RSS & JSON Feed endpoints" },
    post: { summary: "Self-serve create a new Dual-Blog publication (hosted free at /b/<slug>, or connected to your own website + Substack)" }
  },
  "/api/blogs/sites/{site}": {
    get: { summary: "Get configuration and feed URLs for a publication" },
    patch: { summary: "Configure hosting_mode, website_url, substack_url, substack_track, RSS import, or publish webhook" }
  },
  "/api/blogs/sites/{site}/rss/{track}.xml": {
    get: { summary: "Per-site RSS 2.0 feed (all, engineering, or journal — paste journal.xml into Substack Settings -> Import Posts)" }
  },
  "/api/blogs/sites/{site}/feed.json": {
    get: { summary: "CORS-enabled JSON Feed 1.1 for rendering a publication on any external website" }
  },
  "/api/blogs/sites/{site}/posts/{slug}.md": {
    get: { summary: "Download a published post as YAML-frontmatter Markdown" }
  },
  "/api/blogs/sites/{site}/webhooks/deliveries": {
    get: { summary: "List recent signed HMAC-SHA256 webhook and GitHub writeback deliveries (owner-authenticated)" }
  },
  "/api/blogs/sites/{site}/webhooks/test": {
    post: { summary: "Send a signed HMAC-SHA256 test webhook payload to configured target(s) (owner-authenticated)" }
  },
  "/api/blogs/sites/{site}/subscribe": {
    post: { summary: "Subscribe an email address to a publication's native newsletter (public, idempotent)" }
  },
  "/api/blogs/sites/{site}/unsubscribe": {
    get: { summary: "1-click unsubscribe confirmation via ?token=... (public HTML confirmation)" }
  },
  "/api/blogs/sites/{site}/subscribers": {
    get: { summary: "List publication newsletter subscribers as JSON or ?format=csv export (owner-authenticated)" }
  },
  "/api/blogs/sites/{site}/subscribers/{id}": {
    delete: { summary: "Remove a newsletter subscriber from a publication (owner-authenticated)" }
  },
  "/api/blogs/sites/{site}/media": {
    get: { summary: "List uploaded image media metadata for a publication (owner-authenticated)" },
    post: { summary: "Upload a cover or inline image (PNG/JPEG/WebP/GIF, max 750 KB) via JSON base64 or raw image body" }
  },
  "/api/blogs/sites/{site}/media/{id}": {
    get: { summary: "Serve uploaded publication image bytes with immutable Cache-Control" }
  },
  "/api/blogs/sync": {
    post: { summary: "Sync a publication's configured RSS feed and Substack archive into Blog Studio" }
  },
  "/api/blogs/{slug}": {
    get: { summary: "Get full markdown and metadata for one blog post" },
    patch: { summary: "Update title, markdown, track, schedule, or Substack sync metadata" },
    delete: { summary: "Delete a blog post from a publication" }
  },
  "/api/blogs/rss/engineering.xml": {
    get: { summary: "RSS 2.0 feed for the Aitherium Engineering track" }
  },
  "/api/blogs/rss/journal.xml": {
    get: { summary: "RSS 2.0 feed for the Aitherium Journal (Substack-synced) track" }
  }
};
