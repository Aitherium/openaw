// src/intel-swarm.js — openAW Aither Swarm Glass-Box Orchestrator & Auto-Router
// Automatically decides when to engage AitherSearch, MicroSec STIX 2.1, ShadowBroker OSINT,
// and AitherNet Neurons / Nexus RAG, then streams real-time per-lane telemetry + live tokens over SSE.

import { edgeBase, callEdge } from "./workspace-browser.js";
import { mintAwbeamSessionTicket } from "./workspace-mesh.js";
import { callA30Search, isA30SearchEnabled } from "./a30-search-client.js";

const PLACE_RE = /\b(cuba|havana|taiwan|ukraine|kyiv|russia|moscow|china|beijing|iran|tehran|israel|gaza|red sea|hormuz|strait of hormuz|yemen|venezuela|caracas|north korea|pyongyang|south korea|seoul|japan|tokyo|india|pakistan|syria|lebanon|sudan|panama|europe|nato|mexico|canada|arctic|greenland|black sea|south china sea|persian gulf|caribbean|middle east|africa|asia|pentagon|washington)\b/i;

const GEO_OSINT_RE = /\b(shadowbroker|aithernet|osint|intel|intelligence|war|warship|navy|naval|airstrike|strike|missile|drone|radar|ads-?b|ais|vessel|ship|flight|aircraft|satellite|military|troops|conflict|geopolit|sanction|embargo|border|maritime|chokepoint|listening post|sigint|espionage|spy|cia|dni|defense|escalat|coup|blockade)\b/i;

const CYBER_MICROSEC_RE = /\b(microsec|threatfeed|stix|ioc|cve-\d{4}-\d+|cve|zero[- ]?day|0day|exploit|vulnerab|malware|ransomware|apt\d*|breach|cyber|phishing|ddos|firewall|rulepack|advisory|advisories|security|audit|supply[- ]?chain|backdoor|botnet|intrusion|infosec|war|intel|intelligence|espionage|strike|missile|drone|sanction)\b/i;

const NEURONS_MEMORY_RE = /\b(aither|openaw|awdk|awzeal|awsh|awgit|aitheros|aitherium|strata|nexus|neurons|workspace|our|my|remember|earlier|previous|history|doc|docs|repo|codebase|deploy|architecture|local|gpu|fleet|model|lora|bonsai|swarm)\b/i;

const BUILD_APP_INTENT_RE = /^\s*(?:please\s+)?(?:build|create|make|generate|spin up|deploy)\s+(?:me\s+)?(?:a|an)?\s*(?:live\s+)?(?:interactive\s+)?(?:web\s+)?(?:app|tool|dashboard|tracker|calculator|game|quiz|visualizer|chart|board|planner|kanban|timer|monitor|simulator)\b/i;

const SWARM_AUTO_TRIGGER_RE = new RegExp(
  `${GEO_OSINT_RE.source}|${CYBER_MICROSEC_RE.source}`,
  "i"
);

function parseOverride(val) {
  if (val === true || val === "on" || val === "force") return "on";
  if (val === false || val === "off") return "off";
  return "auto";
}

/**
 * Automatically decide which sovereign subsystems to engage for a query,
 * honoring explicit user overrides while defaulting to intelligent auto-routing.
 */
export function planIntelSwarm(query, opts = {}) {
  const q = String(query || "").trim();
  const forceAll = Boolean(opts.forceAll || opts.mode === "swarm");
  const ovMicrosec = parseOverride(opts.microsec);
  const ovSb = parseOverride(opts.shadowbroker);
  const ovNeurons = parseOverride(opts.neurons);

  const placeMatch = PLACE_RE.exec(q);
  const place = placeMatch ? placeMatch[0] : "";
  const hasGeo = Boolean(place || GEO_OSINT_RE.test(q));
  const hasCyber = CYBER_MICROSEC_RE.test(q);
  const hasNeurons = NEURONS_MEMORY_RE.test(q);
  const wantsBuildApp = !forceAll && BUILD_APP_INTENT_RE.test(q);

  const useShadowbroker = ovSb === "on" || (ovSb === "auto" && (forceAll || hasGeo));
  const useMicrosec = ovMicrosec === "on" || (ovMicrosec === "auto" && (forceAll || hasCyber || hasGeo));
  const useNeurons = ovNeurons === "on" || (ovNeurons === "auto" && (forceAll || hasNeurons || hasGeo || hasCyber));

  const lanes = ["aithersearch"];
  if (useMicrosec) lanes.push("microsec");
  if (useShadowbroker) lanes.push("shadowbroker");
  if (useNeurons) lanes.push("neurons");

  const reasons = [];
  if (forceAll) {
    reasons.push("Full Aither Swarm selected (all 4 sovereign intel lanes active)");
  } else {
    if (useShadowbroker) {
      reasons.push(
        place
          ? `Geo/OSINT region detected (${place}) -> auto-engaged ShadowBroker AitherNet`
          : "OSINT/geopolitical signal detected -> auto-engaged ShadowBroker AitherNet"
      );
    }
    if (useMicrosec) {
      reasons.push(
        hasCyber
          ? "Security/threat signal detected -> auto-engaged MicroSec STIX 2.1"
          : "Geopolitical risk context -> auto-engaged MicroSec STIX 2.1 audit"
      );
    }
    if (useNeurons && ovNeurons !== "off") {
      reasons.push(
        hasNeurons
          ? "Workspace/platform context detected -> auto-engaged Neurons / Nexus RAG"
          : "Cross-referencing local AitherNet Neurons memory"
      );
    }
  }
  if (!reasons.length) {
    reasons.push("Live web intelligence via AitherSearch + World-Model Surprise Cache");
  }

  const shouldUseSwarmInAsk =
    forceAll ||
    ovMicrosec === "on" ||
    ovSb === "on" ||
    Boolean(place) ||
    SWARM_AUTO_TRIGGER_RE.test(q);

  return {
    query: q,
    place,
    lanes,
    flags: {
      aithersearch: true,
      microsec: useMicrosec,
      shadowbroker: useShadowbroker,
      neurons: useNeurons,
    },
    reasons,
    auto_routed: !forceAll,
    should_use_swarm: shouldUseSwarmInAsk,
    suggested_mode: wantsBuildApp ? "build" : shouldUseSwarmInAsk ? "swarm" : "ask",
  };
}

function cleanSnippetMarkdown(raw, maxLen = 360) {
  return String(raw || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\((?:https?|mailto):[^)]*\)/gi, "$1")
    .replace(/\[\]\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

const LANE_META = Object.freeze({
  aithersearch: { label: "a30.sh + AitherSearch", target: "12-Specialist Live Web + News Index" },
  microsec: { label: "MicroSec STIX 2.1", target: "threat.a30.services · IOC & Advisories" },
  shadowbroker: { label: "ShadowBroker OSINT", target: "aithernet.aitherium.com · Geo / ADS-B / AIS" },
  neurons: { label: "Neurons / Nexus RAG", target: "Sovereign Vector Memory" },
});

function buildSwarmSystemPrompt(lanes) {
  return [
    `You are the openAW Aither Swarm Orchestrator unifying ${lanes.join(", ")}.`,
    "Use ZERO emojis anywhere in your response.",
    "Format cleanly in Markdown with blank lines between sections:",
    "### Executive Answer",
    "Give a crisp, direct synthesis answering the user's question with inline citations like [1], [2].",
    "",
    "### Key Findings",
    "- Bullet each concrete finding on its own line starting with '- ' and ending with citations [1].",
    "",
    "### MicroSec & Challenger Audit",
    "- State the concrete security, geopolitical, or epistemic risks, what remains unverified, and a numeric Confidence score (0.0 to 1.0).",
  ].join("\n");
}

async function collectSovereignStream(env, sysPrompt, userPrompt, onDelta, fetchImpl = fetch) {
  if (!env || !env.AITHER_BROWSER_EDGE_URL || !env.AWBEAM_EDGE_SIGNING_KEY) return null;
  const edge = edgeBase(env);
  if (!edge) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const ticket = await mintAwbeamSessionTicket(
    {
      host: edge.host,
      sub: "openaw-public-router",
      login: "openaw",
      scope: "public",
      role: "user",
      caps: ["llm"],
      exp: nowSec + 300,
    },
    String(env.AWBEAM_EDGE_SIGNING_KEY || "").trim()
  );
  const reqModel = (env && env.OPENAW_SOVEREIGN_MODEL) || "aitherzeal-35b";
  let upstream;
  try {
    upstream = await fetchImpl(`${edge.base}/api/llm/chat`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ticket}`,
        "content-type": "application/json",
        accept: "text/event-stream",
        "user-agent": "openaw-swarm/1.0",
      },
      body: JSON.stringify({
        model: reqModel,
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 1300,
        temperature: 0.3,
        stream: true,
        enable_thinking: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(26000),
    });
  } catch {
    return null;
  }
  if (!upstream || !upstream.ok || !upstream.body) return null;
  const ct = String(upstream.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("text/event-stream")) {
    const j = await upstream.json().catch(() => null);
    const txt = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    if (!txt) return null;
    if (onDelta) await onDelta(txt);
    return { answer: txt, engine: `sovereign:${(j && j.model) || reqModel}`, tier: "tier1:sovereign" };
  }

  const reader = upstream.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let full = "";
  let usedModel = reqModel;
  let inThink = false;

  const processLine = async (rawLine) => {
    const ln = rawLine.trim();
    if (!ln.startsWith("data:")) return;
    const payload = ln.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let ev;
    try { ev = JSON.parse(payload); } catch { return; }
    if (ev.model) usedModel = String(ev.model);
    let delta =
      (ev.choices && ev.choices[0] && ev.choices[0].delta && ev.choices[0].delta.content) ||
      (ev.choices && ev.choices[0] && ev.choices[0].message && ev.choices[0].message.content) ||
      "";
    if (!delta) return;
    // Strip <think>...</think> safely across arbitrary chunk boundaries (including same-chunk open+close)
    let visible = "";
    let rem = delta;
    while (rem.length > 0) {
      if (inThink) {
        const endIdx = rem.indexOf("</think>");
        if (endIdx === -1) {
          rem = "";
        } else {
          inThink = false;
          rem = rem.slice(endIdx + 8);
        }
      } else {
        const startIdx = rem.indexOf("<think>");
        if (startIdx === -1) {
          visible += rem;
          rem = "";
        } else {
          visible += rem.slice(0, startIdx);
          inThink = true;
          rem = rem.slice(startIdx + 7);
        }
      }
    }
    if (visible) {
      full += visible;
      if (onDelta) await onDelta(visible);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const rawLine of lines) {
        await processLine(rawLine);
      }
    }
    buf += dec.decode();
    if (buf.trim()) {
      for (const rawLine of buf.split("\n")) {
        await processLine(rawLine);
      }
    }
  } catch {
    if (!full.trim()) return null;
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const clean = full.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!clean) return null;
  return { answer: clean, engine: `sovereign:${usedModel}`, tier: "tier1:sovereign" };
}

async function collectCloudflareAiStream(env, sysPrompt, userPrompt, onDelta) {
  if (!env || !env.AI || typeof env.AI.run !== "function") return null;
  const cfModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  try {
    const out = await env.AI.run(cfModel, {
      messages: [
        { role: "system", content: sysPrompt },
        { role: "user", content: userPrompt },
      ],
      max_tokens: 1300,
      temperature: 0.3,
      stream: true,
    });
    if (out && typeof out.getReader === "function") {
      const reader = out.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let full = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const rawLine of lines) {
          const ln = rawLine.trim();
          if (!ln.startsWith("data:")) continue;
          const payload = ln.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let ev;
          try { ev = JSON.parse(payload); } catch { continue; }
          const delta =
            (typeof ev.response === "string" ? ev.response : "") ||
            (ev.choices && ev.choices[0] && ev.choices[0].delta && ev.choices[0].delta.content) ||
            "";
          if (delta) {
            full += delta;
            if (onDelta) await onDelta(delta);
          }
        }
      }
      if (full.trim()) {
        return { answer: full.trim(), engine: "cf-ai:llama-3.3-70b-instruct-fp8-fast", tier: "tier2:cloudflare-ai" };
      }
    } else if (out) {
      const txt = String(
        out.response ||
        (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content) ||
        ""
      ).trim();
      if (txt) {
        if (onDelta) await onDelta(txt);
        return { answer: txt, engine: "cf-ai:llama-3.3-70b-instruct-fp8-fast", tier: "tier2:cloudflare-ai" };
      }
    }
  } catch {}
  return null;
}

export async function handleIntelSwarmRoute(req, env, ctx, url, deps = {}) {
  const {
    json,
    errorResponse,
    requireComputeAuth,
    runSovereignFleetChat,
    resolveDynamicTemplate,
    resolveSovereignModelWithLora,
    renderTemplateSystemPrompt,
    fetchImpl = fetch,
    callEdgeImpl = callEdge,
  } = deps;

  if (requireComputeAuth) {
    const authErr = await requireComputeAuth(req, env, "Aither Swarm");
    if (authErr) return authErr;
  }
  const ct = (req.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
  if (ct !== "application/json") {
    return errorResponse(415, "bad_content_type", "Send Content-Type: application/json");
  }
  const rawBody = await req.text();
  if (rawBody.length > 32768) return errorResponse(413, "too_large", "Request body too large");
  let body = null;
  try { body = JSON.parse(rawBody); } catch { return errorResponse(400, "invalid_json", "Expected JSON object"); }

  const q = String((body && body.query) || "").trim().slice(0, 400);
  if (!q) return errorResponse(400, "empty_query", "Query is required");

  const accept = String(req.headers.get("accept") || "").toLowerCase();
  const wantsStream = Boolean(body.stream) || accept.includes("text/event-stream");

  const plan = planIntelSwarm(q, {
    mode: body.mode || (body.auto ? "ask" : "swarm"),
    forceAll: body.mode === "swarm" || (!body.auto && body.microsec !== false && body.shadowbroker !== false),
    microsec: body.microsec,
    shadowbroker: body.shadowbroker,
    neurons: body.neurons,
  });

  const tfBase = String((env && env.AITHER_THREATFEED_ORIGIN) || "https://threat.a30.services").replace(/\/$/, "");
  const sbBase = String((env && env.AITHER_SHADOWBROKER_ORIGIN) || "https://aithernet.aitherium.com").replace(/\/$/, "");
  const asBase = String((env && env.AITHER_SEARCH_ORIGIN) || "https://studio.aitherium.com").replace(/\/$/, "");
  const ua = { "user-agent": "openaw-swarm/1.0", accept: "application/json" };
  const placeQ = plan.place || q.split(/\s+/).slice(0, 2).join(" ");

  async function executeSwarm(emit) {
    const started = Date.now();
    const laneTelemetry = {};

    await emit({
      type: "plan",
      query: q,
      lanes: plan.lanes,
      reasons: plan.reasons,
      place: plan.place,
      auto_routed: plan.auto_routed,
      started_at: new Date(started).toISOString(),
    });

    for (const laneId of plan.lanes) {
      const lm = LANE_META[laneId] || { label: laneId, target: "" };
      laneTelemetry[laneId] = { lane: laneId, label: lm.label, target: lm.target, status: "running", elapsed_ms: 0, count: 0, summary: "Querying..." };
      await emit({ type: "lane_start", ...laneTelemetry[laneId] });
    }

    const finishLane = async (laneId, status, count, summary, extra = {}) => {
      const elapsed_ms = Date.now() - started;
      const lm = LANE_META[laneId] || { label: laneId, target: "" };
      const rec = { lane: laneId, label: lm.label, target: lm.target, status, elapsed_ms, count, summary, ...extra };
      laneTelemetry[laneId] = rec;
      await emit({ type: "lane_done", ...rec });
    };

    const runAitherSearch = async () => {
      const cleanQ = q.replace(/\bGTM\b/gi, "go-to-market");
      if (isA30SearchEnabled(env)) {
        try {
          const a30 = await callA30Search(env, {
            query: cleanQ,
            endpoint: "/api/search",
            mode: "deep",
            synthesize: false,
            maxResults: 8,
            timeoutMs: 7000,
            fetchImpl,
          });
          if (a30 && a30.results && a30.results.length) {
            const hits = a30.results.slice(0, 6).map((r) => ({
              title: String(r.title || r.url || "a30.sh").slice(0, 160),
              url: String(r.url || ""),
              snippet: cleanSnippetMarkdown(r.snippet || "", 340),
              provider: r.specialist ? `a30.sh:${r.specialist}` : "a30.sh",
            }));
            const domains = [...new Set(hits.map((h) => { try { return new URL(h.url).hostname.replace(/^www\./, ""); } catch { return ""; } }).filter(Boolean))].slice(0, 3);
            const specs = Array.isArray(a30.specialists_dispatched) && a30.specialists_dispatched.length
              ? ` via ${a30.specialists_dispatched.slice(0, 3).join(", ")}`
              : "";
            await finishLane(
              "aithersearch",
              "done",
              hits.length,
              `a30.sh · ${hits.length} live sources${specs}${domains.length ? ` (${domains.join(", ")})` : ""}`
            );
            return hits;
          }
        } catch {}
      }
      try {
        const res = await fetchImpl(`${asBase}/api/search/query`, {
          method: "POST",
          headers: { ...ua, "content-type": "application/json" },
          body: JSON.stringify({ query: cleanQ, max_results: 6, synthesize: false }),
          signal: AbortSignal.timeout(7000),
        });
        const d = res.ok ? await res.json().catch(() => null) : null;
        const hits = ((d && d.results) || []).slice(0, 5).map((r) => ({
          title: String(r.title || r.url || "AitherSearch").slice(0, 160),
          url: String(r.url || ""),
          snippet: cleanSnippetMarkdown(r.snippet || "", 340),
          provider: "aithersearch",
        }));
        const domains = [...new Set(hits.map((h) => { try { return new URL(h.url).hostname.replace(/^www\./, ""); } catch { return ""; } }).filter(Boolean))].slice(0, 3);
        await finishLane(
          "aithersearch",
          hits.length ? "done" : "empty",
          hits.length,
          hits.length ? `${hits.length} live sources (${domains.join(", ")})` : "0 live hits"
        );
        return hits;
      } catch {
        await finishLane("aithersearch", "error", 0, "Search upstream timeout");
        return [];
      }
    };

    const runMicrosec = async () => {
      if (!plan.flags.microsec) return [];
      try {
        const [advList, healthList] = await Promise.all([
          fetchImpl(`${tfBase}/advisories?limit=12`, { headers: ua, signal: AbortSignal.timeout(5000) })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => ((d && d.advisories) || []).slice(0, 3).map((a) => ({
              title: `${String(a.title || a.advisory_id || "MicroSec Advisory").slice(0, 140)} [${String(a.severity || "high").toUpperCase()}]`,
              url: String(a.canonical_url || a.hub_url || `${tfBase}/advisories`),
              snippet: `AitherThreatFeed STIX 2.1 · ${a.advisory_id || ""} · Published ${String(a.published_utc || "").slice(0, 10)} · Sensor ${a.sensor_pair_id || "global"}`,
              provider: "microsec_threatfeed",
            })))
            .catch(() => []),
          fetchImpl(`${tfBase}/health`, { headers: ua, signal: AbortSignal.timeout(3500) })
            .then((r) => (r.ok ? r.json() : null))
            .then((h) => h && h.status === "healthy" ? [{
              title: `MicroSec AitherThreatFeed STIX ${h.stix_version || "2.1"} (${((h.collections && h.collections["public-advisories"]) || 0).toLocaleString()} IOCs · ${h.advisory_count || 0} Advisories)`,
              url: String(h.advisory_hub || "https://openaw.org/p/aitherium-security"),
              snippet: `Rulepack engines: ${(h.rulepack_engines || ["AitherFirewall", "AitherGuard", "MicroSec"]).join(", ")}.`,
              provider: "microsec_threatfeed",
              _meta: { iocs: (h.collections && h.collections["public-advisories"]) || 0, advisories: h.advisory_count || 0 },
            }] : [])
            .catch(() => []),
        ]);
        const hits = [...advList, ...healthList];
        const hm = healthList[0] && healthList[0]._meta;
        const summary = hm
          ? `STIX 2.1 live · ${Number(hm.iocs).toLocaleString()} IOCs · ${hm.advisories} advisories`
          : hits.length
            ? `${hits.length} threat advisories loaded`
            : "MicroSec feed reachable (0 matching advisories)";
        await finishLane("microsec", hits.length ? "done" : "empty", hits.length, summary);
        return hits.map(({ _meta, ...rest }) => rest);
      } catch {
        await finishLane("microsec", "error", 0, "ThreatFeed unreachable");
        return [];
      }
    };

    const runShadowbroker = async () => {
      if (!plan.flags.shadowbroker) return [];
      try {
        let coordsSummary = "";
        let netSummary = "";
        const [geoList, netList] = await Promise.all([
          placeQ
            ? fetchImpl(`${sbBase}/api/geocode/search?q=${encodeURIComponent(placeQ)}`, { headers: ua, signal: AbortSignal.timeout(4000) })
                .then((r) => (r.ok ? r.json() : null))
                .then(async (g) => {
                  const top = g && Array.isArray(g.results) && g.results[0];
                  if (!top || top.lat == null || top.lng == null) return [];
                  const dr = await fetchImpl(`${sbBase}/api/region-dossier?lat=${encodeURIComponent(top.lat)}&lng=${encodeURIComponent(top.lng)}`, { headers: ua, signal: AbortSignal.timeout(5000) }).catch(() => null);
                  const dos = dr && dr.ok ? await dr.json().catch(() => null) : null;
                  if (!dos) return [];
                  const loc = dos.location || {};
                  const ctry = dos.country || {};
                  const local = dos.local || {};
                  const label = String(loc.country || top.label || placeQ);
                  coordsSummary = `${label} (${Number(top.lat).toFixed(2)}, ${Number(top.lng).toFixed(2)})`;
                  return [{
                    title: `ShadowBroker Region Dossier: ${coordsSummary}`,
                    url: `${sbBase}/?lat=${encodeURIComponent(top.lat)}&lng=${encodeURIComponent(top.lng)}`,
                    snippet: cleanSnippetMarkdown([loc.display_name, ctry.government_type, local.summary || local.description].filter(Boolean).join(" · "), 360),
                    provider: "shadowbroker_osint",
                  }];
                })
                .catch(() => [])
            : Promise.resolve([]),
          fetchImpl(`${sbBase}/api/mesh/infonet/status`, { headers: ua, signal: AbortSignal.timeout(3500) })
            .then((r) => (r.ok ? r.json() : null))
            .then((st) => {
              if (!st) return [];
              netSummary = `${st.network_id || "infonet"} · ${st.active_events || 0} active events`;
              return [{
                title: `AitherNet ShadowBroker Intercept Board (${st.network_id || "infonet"})`,
                url: `${sbBase}/`,
                snippet: `Live global ADS-B flights, AIS vessels, satellites & OSINT intercept board. Active InfoNet events: ${st.active_events || 0}.`,
                provider: "shadowbroker_osint",
              }];
            })
            .catch(() => []),
        ]);
        const hits = [...geoList, ...netList];
        const summary = [coordsSummary, netSummary].filter(Boolean).join(" · ") || `${hits.length} OSINT feeds`;
        await finishLane("shadowbroker", hits.length ? "done" : "empty", hits.length, summary);
        return hits;
      } catch {
        await finishLane("shadowbroker", "error", 0, "ShadowBroker unreachable");
        return [];
      }
    };

    const runNeurons = async () => {
      if (!plan.flags.neurons) return [];
      if (!env || !env.AITHER_BROWSER_EDGE_URL || !env.AWBEAM_EDGE_SIGNING_KEY) {
        await finishLane("neurons", "empty", 0, "Local Neurons edge unconfigured");
        return [];
      }
      try {
        const r = await callEdgeImpl(env, { id: "openaw-swarm-neurons", login: "openaw" }, {
          path: "/api/nexus/rag",
          caps: ["nexus"],
          scope: "public",
          timeoutMs: 5000,
          body: { query: q, top_k: 4 },
        });
        const list = (r && r.data && (r.data.results || r.data.matches || r.data.chunks)) || [];
        const hits = list.slice(0, 3).map((x, idx) => ({
          title: String(x.title || x.source || `AitherNet Neuron #${idx + 1}`).slice(0, 150),
          url: String(x.url || "https://app.aitherium.com/nexus"),
          snippet: cleanSnippetMarkdown(x.text || x.content || x.snippet || "", 320),
          provider: "aithernet_neurons",
        }));
        await finishLane(
          "neurons",
          hits.length ? "done" : "empty",
          hits.length,
          hits.length ? `${hits.length} sovereign memory chunks recalled` : "0 workspace memory hits"
        );
        return hits;
      } catch {
        await finishLane("neurons", "empty", 0, "Nexus RAG skipped (timeout)");
        return [];
      }
    };

    const [asHits, msHits, sbHits, nrHits] = await Promise.all([
      runAitherSearch(),
      runMicrosec(),
      runShadowbroker(),
      runNeurons(),
    ]);

    const seen = new Set();
    const sources = [];
    for (const item of [...msHits, ...sbHits, ...nrHits, ...asHits]) {
      if (!item || !item.url || seen.has(item.url)) continue;
      seen.add(item.url);
      sources.push({ index: sources.length + 1, ...item });
    }

    await emit({ type: "sources", sources });

    const ctxText = sources
      .slice(0, 12)
      .map((s) => `[${s.index}] (${s.provider}) ${s.title} — ${s.url}\n${s.snippet}`)
      .join("\n\n");
    const reqTemplate = String((body && (body.template_id || body.template)) || "auto").trim();
    const reqLora = String((body && body.lora) || "auto").trim();
    const reqModel = String((body && body.model) || "aither-auto").trim();
    const activeTemplate = typeof resolveDynamicTemplate === "function"
      ? await resolveDynamicTemplate(env && env.DB, {
          requestedTemplate: reqTemplate,
          query: q,
          mode: "swarm",
          specialistIds: plan.lanes,
        }).catch(() => null)
      : null;
    const routed = activeTemplate && typeof resolveSovereignModelWithLora === "function"
      ? resolveSovereignModelWithLora({
          template: activeTemplate,
          requestedModel: reqModel,
          requestedLora: reqLora,
          env,
        })
      : { model: (env && env.OPENAW_SOVEREIGN_MODEL) || "aitherzeal-35b", lora: "", base_model: (env && env.OPENAW_SOVEREIGN_MODEL) || "aitherzeal-35b" };
    const sysPrompt = activeTemplate && typeof renderTemplateSystemPrompt === "function"
      ? renderTemplateSystemPrompt(activeTemplate, { activeNames: plan.lanes.join(", "), mode: "swarm" })
      : buildSwarmSystemPrompt(plan.lanes);
    const userPrompt = `Question: ${q}\n\nLive Sovereign Swarm Intelligence:\n${ctxText || "(No external hits — answer directly with clear analytical depth.)"}`;

    const synthStart = Date.now();
    let ttftMs = null;
    await emit({
      type: "synthesis_start",
      tier: "tier1:sovereign",
      model: routed.model,
      target: "Sovereign GPU Fleet (RTX 5090 / DGX Spark · local)",
      source_count: sources.length,
    });

    const onDelta = async (delta) => {
      if (ttftMs === null) ttftMs = Date.now() - synthStart;
      await emit({ type: "delta", text: delta });
    };

    let synth = null;
    if (wantsStream) {
      synth = await collectSovereignStream(env, sysPrompt, userPrompt, onDelta, fetchImpl);
      if (!synth) {
        await emit({
          type: "synthesis_tier",
          tier: "tier2:cloudflare-ai",
          model: "llama-3.3-70b-instruct-fp8-fast",
          target: "Cloudflare Edge GPU Overflow",
          reason: "sovereign_busy_or_timeout",
        });
        synth = await collectCloudflareAiStream(env, sysPrompt, userPrompt, onDelta);
      }
    } else {
      if (typeof runSovereignFleetChat === "function") {
        const thinkOn = Boolean(activeTemplate && activeTemplate.enable_thinking);
        const thinkBudget = thinkOn ? Math.min(1024, Number((activeTemplate && activeTemplate.reasoning_budget) || 512)) : 0;
        const sov = await runSovereignFleetChat(env, sysPrompt, userPrompt, {
          maxTokens: ((activeTemplate && activeTemplate.max_tokens) || 1300) + thinkBudget,
          temperature: typeof (activeTemplate && activeTemplate.temperature) === "number" ? activeTemplate.temperature : 0.3,
          timeoutMs: 26000,
          enableThinking: thinkOn,
          reasoningBudget: thinkBudget,
          model: routed.model,
          lora: routed.lora || undefined,
          templateId: activeTemplate ? activeTemplate.id : undefined,
        });
        if (sov && (sov.answer || sov.text)) {
          synth = {
            answer: String(sov.answer || sov.text).replace(/<think>[\s\S]*?<\/think>/gi, "").trim(),
            engine: sov.engine || `sovereign:${routed.model}`,
            tier: "tier1:sovereign",
          };
        }
      }
      if (!synth) {
        synth = await collectCloudflareAiStream(env, sysPrompt, userPrompt, null);
      }
    }

    let answer = (synth && synth.answer) || "";
    let engine = (synth && synth.engine) || "swarm-edge-fallback";
    let tier = (synth && synth.tier) || "edge-fallback";
    if (!answer) {
      answer = sources.length
        ? `### Executive Answer\n\nLive sovereign intelligence collected across ${plan.lanes.join(", ")}:\n\n### Key Findings\n` +
          sources.slice(0, 6).map((s) => `- **${s.title}** — ${s.snippet} [${s.index}]`).join("\n")
        : "No swarm intelligence sources returned.";
      if (wantsStream) await onDelta(answer);
    }

    const donePayload = {
      ok: true,
      query: q,
      plan,
      lanes: plan.lanes,
      lane_telemetry: laneTelemetry,
      sources,
      answer,
      engine,
      tier,
      ...(activeTemplate ? { template_id: activeTemplate.id, template_name: activeTemplate.name, lora_adapter: routed.lora, base_model: routed.base_model } : {}),
      elapsed_ms: Date.now() - started,
      ttft_ms: ttftMs,
    };
    await emit({ type: "done", ...donePayload });
    return donePayload;
  }

  if (!wantsStream) {
    const result = await executeSwarm(async () => {});
    return json(result, 200);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = async (obj) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {}
      };
      try {
        await executeSwarm(send);
      } catch (err) {
        await send({ type: "error", message: String((err && err.message) || err) });
      } finally {
        try { controller.enqueue(encoder.encode("data: [DONE]\n\n")); } catch {}
        try { controller.close(); } catch {}
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-store",
      "x-accel-buffering": "no",
    },
  });
}
