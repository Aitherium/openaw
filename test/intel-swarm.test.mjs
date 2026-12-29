import test from "node:test";
import assert from "node:assert/strict";
import { planIntelSwarm, handleIntelSwarmRoute } from "../src/intel-swarm.js";

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function errorResponse(status, code, message) {
  return json({ ok: false, error: { code, message } }, status);
}

test("planIntelSwarm: auto-routes geopolitical, cyber, build-app, and everyday queries cleanly", () => {
  const geo = planIntelSwarm("intel war in cuba", { mode: "ask" });
  assert.equal(geo.place.toLowerCase(), "cuba");
  assert.equal(geo.should_use_swarm, true);
  assert.equal(geo.flags.shadowbroker, true);
  assert.equal(geo.flags.microsec, true);
  assert.equal(geo.flags.neurons, true);
  assert.equal(geo.suggested_mode, "swarm");

  const cyber = planIntelSwarm("CVE-2026-1337 zero-day exploit advisory", { mode: "ask" });
  assert.equal(cyber.should_use_swarm, true);
  assert.equal(cyber.flags.microsec, true);
  assert.equal(cyber.flags.shadowbroker, false);

  const app = planIntelSwarm("build me an interactive tracker app for iran and cuba", { mode: "ask" });
  assert.equal(app.suggested_mode, "build");

  const plain = planIntelSwarm("how does sourdough fermentation work", { mode: "ask" });
  assert.equal(plain.should_use_swarm, false);
  assert.deepEqual(plain.lanes, ["aithersearch"]);

  // Explicit off override respected
  const muted = planIntelSwarm("intel war in cuba", { mode: "ask", shadowbroker: false, microsec: false });
  assert.equal(muted.flags.shadowbroker, false);
  assert.equal(muted.flags.microsec, false);
});

test("handleIntelSwarmRoute: streams real SSE plan, lane_start, lane_done, sources, synthesis deltas, and done with zero emojis", async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/search/query")) {
      return json({
        results: [
          {
            title: "Cuba Intel Update",
            url: "https://example.org/cuba-intel",
            snippet: "By [Reporter](https://example.org/r) Live report from Havana.",
          },
        ],
      });
    }
    if (u.includes("/advisories")) {
      return json({ advisories: [{ title: "Maritime SIGINT Alert", severity: "high", advisory_id: "ADV-1", canonical_url: "https://threat.a30.services/adv-1" }] });
    }
    if (u.includes("/health")) {
      return json({ status: "healthy", stix_version: "2.1", advisory_count: 14, collections: { "public-advisories": 1420 } });
    }
    if (u.includes("/api/geocode/search")) {
      return json({ results: [{ label: "Cuba", lat: 23.01, lng: -80.83 }] });
    }
    if (u.includes("/api/region-dossier")) {
      return json({ location: { country: "Cuba", display_name: "Matanzas, Cuba" }, country: { government_type: "unitary state" } });
    }
    if (u.includes("/api/mesh/infonet/status")) {
      return json({ network_id: "sb-testnet-0", active_events: 2 });
    }
    return json({});
  };

  const env = {
    AI: {
      run: async () => ({
        response: "### Executive Answer\n\nLive intel synthesized [1].\n\n### Key Findings\n- First finding [1].\n\n### MicroSec & Challenger Audit\n- High risk. Confidence score: 0.82.",
      }),
    },
  };

  const req = new Request("https://www.openaw.org/api/intel/swarm", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ query: "intel war in cuba", mode: "ask", auto: true, stream: true }),
  });

  const res = await handleIntelSwarmRoute(req, env, null, new URL(req.url), {
    json,
    errorResponse,
    fetchImpl: mockFetch,
  });

  assert.equal(res.status, 200);
  assert.ok(res.headers.get("content-type").includes("text/event-stream"));
  const text = await res.text();
  const events = text
    .split("\n")
    .filter((l) => l.startsWith("data:") && !l.includes("[DONE]"))
    .map((l) => JSON.parse(l.slice(5).trim()));

  const types = events.map((e) => e.type);
  assert.ok(types.includes("plan"));
  assert.ok(types.includes("lane_start"));
  assert.ok(types.includes("lane_done"));
  assert.ok(types.includes("sources"));
  assert.ok(types.includes("synthesis_start"));
  assert.ok(types.includes("delta"));
  assert.ok(types.includes("done"));

  const done = events.find((e) => e.type === "done");
  assert.equal(done.ok, true);
  assert.ok(done.lanes.includes("shadowbroker"));
  assert.ok(done.lanes.includes("microsec"));
  assert.ok(done.sources.some((s) => s.provider === "shadowbroker_osint"));
  assert.ok(done.sources.some((s) => s.provider === "microsec_threatfeed"));
  // Markdown link stripped from snippet
  const asSrc = done.sources.find((s) => s.provider === "aithersearch");
  assert.ok(asSrc && !asSrc.snippet.includes("](https://"));
  // Zero shield emoji
  assert.ok(!done.answer.includes("\uD83D\uDEE1"));
});
