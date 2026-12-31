import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "public", "index.html");

test("public/index.html exposes semantic a30.sh backlink while keeping zero external <a> links", () => {
  const html = readFileSync(INDEX_HTML_PATH, "utf8");

  // Strict conversion gate: ZERO external <a href="http(s)://..."> tags on /
  const externalAnchors = html.match(/<a\b[^>]*\bhref=["']https?:\/\//gi) || [];
  assert.equal(externalAnchors.length, 0, "index.html must keep zero external <a> links");

  // Semantic <link rel="related"> backlink in <head>
  assert.match(
    html,
    /<link\s+rel="related"\s+href="https:\/\/a30\.sh\/"[^>]*>/i,
    "index.html must include <link rel=\"related\" href=\"https://a30.sh/\">"
  );

  // Structured JSON-LD graph exposes https://a30.sh/ via WebSite.relatedLink and Organization.sameAs
  const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(ldMatch, "index.html must include an application/ld+json script block");
  const ld = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(ld["@graph"]), "JSON-LD @graph must be an array");

  const website = ld["@graph"].find((n) => n["@type"] === "WebSite");
  const org = ld["@graph"].find((n) => n["@type"] === "Organization");
  assert.ok(website, "JSON-LD must include WebSite node");
  assert.ok(org, "JSON-LD must include Organization node");
  assert.equal(website.relatedLink, "https://a30.sh/");
  assert.ok(Array.isArray(org.sameAs) && org.sameAs.includes("https://a30.sh/"));
});
