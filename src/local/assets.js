// src/local/assets.js — Safe ./public/* static asset fetcher with strict containment
import fs from "node:fs";
import path from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".apk": "application/vnd.android.package-archive"
};

function parseHeadersConfig(headersFilePath) {
  const rules = [];
  if (!fs.existsSync(headersFilePath)) return rules;
  const lines = fs.readFileSync(headersFilePath, "utf8").split(/\r?\n/);
  let current = null;
  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;
    if (!/^\s/.test(rawLine)) {
      current = { pattern: rawLine.trim(), headers: [] };
      rules.push(current);
      continue;
    }
    if (current) {
      const idx = rawLine.indexOf(":");
      if (idx > 0) {
        const name = rawLine.slice(0, idx).trim();
        const val = rawLine.slice(idx + 1).trim();
        const lower = name.toLowerCase();
        // Never set CSP or HSTS here so src/worker.js withSecurity(res, env) controls them
        if (lower === "content-security-policy" || lower === "strict-transport-security") {
          continue;
        }
        current.headers.push([name, val]);
      }
    }
  }
  return rules;
}

function matchPattern(pattern, pathname) {
  if (pattern === "/*") return true;
  if (pattern.endsWith("*")) {
    const prefix = pattern.slice(0, -1);
    return pathname.startsWith(prefix);
  }
  return pathname === pattern;
}

export function createLocalAssets(publicDir) {
  const publicRoot = path.resolve(publicDir);
  const headerRules = parseHeadersConfig(path.join(publicRoot, "_headers"));

  function resolveCandidate(relPath) {
    const cleanRel = relPath.replace(/^\/+/, "");
    const resolved = path.resolve(publicRoot, cleanRel);
    if (resolved !== publicRoot && !resolved.startsWith(publicRoot + path.sep)) {
      return null;
    }
    return resolved;
  }

  return {
    async fetch(req) {
      const method = (req && req.method ? req.method : "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }

      const url = new URL(req.url);
      let decodedPath;
      try {
        decodedPath = decodeURIComponent(url.pathname);
      } catch {
        return new Response("Bad Request", { status: 400 });
      }

      if (decodedPath.includes("\0")) {
        return new Response("Bad Request", { status: 400 });
      }

      // Check raw traversal segments before path normalization
      if (decodedPath.split("/").some((seg) => seg === "..")) {
        return new Response("Forbidden", { status: 403 });
      }

      const normalized = path.posix.normalize(decodedPath);
      if (normalized === "/_headers" || normalized.startsWith("/_headers/")) {
        return new Response("Not Found", { status: 404 });
      }

      const candidates = [];
      if (normalized === "/") {
        candidates.push("index.html");
      } else {
        const rel = normalized.replace(/^\/+/, "");
        candidates.push(rel);
        candidates.push(path.posix.join(rel, "index.html"));
        if (!path.posix.extname(rel)) {
          candidates.push(`${rel}.html`);
        }
      }

      let foundPath = null;
      let stat = null;
      for (const rel of candidates) {
        const candidate = resolveCandidate(rel);
        if (!candidate) {
          return new Response("Forbidden", { status: 403 });
        }
        try {
          const st = fs.statSync(candidate);
          if (st.isFile()) {
            // Confirm realpath containment as well (defense against symlinks escaping publicRoot)
            const real = fs.realpathSync(candidate);
            const realRoot = fs.realpathSync(publicRoot);
            if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
              return new Response("Forbidden", { status: 403 });
            }
            foundPath = real;
            stat = st;
            break;
          }
        } catch {
        }
      }

      if (!foundPath || !stat) {
        return new Response("Not Found", { status: 404 });
      }

      const ext = path.extname(foundPath).toLowerCase();
      const headers = new Headers();
      headers.set("content-type", MIME_TYPES[ext] || "application/octet-stream");
      headers.set("content-length", String(stat.size));

      for (const rule of headerRules) {
        if (matchPattern(rule.pattern, normalized)) {
          for (const [k, v] of rule.headers) {
            headers.set(k, v);
          }
        }
      }

      const body = method === "HEAD" ? null : fs.readFileSync(foundPath);
      return new Response(body, { status: 200, headers });
    }
  };
}
