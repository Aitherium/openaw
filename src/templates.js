// Dynamic Canned Chat Templates & Dynamic LoRA Cartridge Registry for a30.sh / AitherOS.
// Templates are loadable dynamically from D1 (`chat_templates` table) with built-in defaults,
// binding each task/specialist to a structured output contract + live awseal-verified LoRA cartridge
// (aitherzeal-35b:<lora> on RTX 5090/Spark, or swappable to aithercore-14b when enabled).

export const DYNAMIC_LORAS = Object.freeze([
  {
    id: "auto",
    label: "Auto (Template-Bound LoRA)",
    adapter: "",
    description: "Automatically selects the optimal live awseal-verified LoRA for the active chat template.",
  },
  {
    id: "decision",
    label: "Decision & Strategy LoRA (:decision)",
    adapter: "decision",
    gguf: "aitherzeal-decision-v1-lora.gguf",
    description: "Executive decisions, GTM playbooks, legal/financial briefs, and structured trade-offs.",
  },
  {
    id: "ignis",
    label: "Ignis Verifier & Security LoRA (:ignis)",
    adapter: "ignis",
    gguf: "aitherzeal-ignis-verifier-v1-lora.gguf",
    description: "Adversarial verification, MicroSec threat advisories, and Swarm Challenger Audits.",
  },
  {
    id: "metaskills",
    label: "MetaSkills Research & Engineering LoRA (:metaskills)",
    adapter: "metaskills",
    gguf: "aitherzeal-metaskills-v1-lora.gguf",
    description: "Deep scientific synthesis, architecture specs, code analysis, and synaptic RAG.",
  },
  {
    id: "tool-reach",
    label: "Tool-Reach & Structured JSON LoRA (:tool-reach)",
    adapter: "tool-reach",
    gguf: "aitherzeal-tool-reach-v1-lora.gguf",
    description: "Schema-strict JSON output, function calling, and A2A tool orchestration.",
  },
  {
    id: "intent-slot-router",
    label: "Intent & Slot Router LoRA (:intent-slot-router)",
    adapter: "intent-slot-router",
    gguf: "aitherzeal-intent-slot-router-v1-lora.gguf",
    description: "Fast classification, intent routing, and multi-specialist dispatch.",
  },
  {
    id: "svg-omni",
    label: "SVG & Visual Architecture LoRA (:svg-omni)",
    adapter: "svg-omni",
    gguf: "aitherzeal-svg-omni-v1-lora.gguf",
    description: "System architecture diagrams, clean SVG layouts, and visual specifications.",
  },
  {
    id: "voice",
    label: "Spoken Voice Brief LoRA (:voice)",
    adapter: "voice",
    gguf: "aitherzeal-voice-spoken-v1-lora.gguf",
    description: "Tight, natural 1-4 sentence spoken briefings with zero markdown clutter.",
  },
  {
    id: "none",
    label: "Base Spine Only (No LoRA)",
    adapter: "none",
    description: "Runs directly on the base sovereign model weights without a LoRA adapter.",
  },
]);

export const LORA_ADAPTER_SET = new Set(
  DYNAMIC_LORAS.map((l) => l.adapter).filter((a) => a && a !== "none")
);

export const BUILTIN_CHAT_TEMPLATES = Object.freeze([
  {
    id: "executive_brief",
    name: "Executive Brief",
    category: "general",
    icon: "⚡",
    lora: "decision",
    base_model: "aitherzeal-35b",
    temperature: 0.25,
    max_tokens: 1000,
    enable_thinking: false,
    reasoning_budget: 0,
    description: "Crisp Perplexity-grade executive answer with cited evidence and next actions.",
    output_sections: [
      "Executive Answer (2-3 direct sentences — no filler, no clarifying questions)",
      "Key Findings (bulleted with concrete metrics & inline [1], [2] citations)",
      "Trade-Offs & Watchpoints",
      "Recommended Next Actions",
    ],
    system_template:
      "You are a30.sh running template `executive_brief` (active specialists: {{active_specialists}}). " +
      "Follow the exact section skeleton below. Lead immediately with the answer — never copy-paste raw snippets or ask vague follow-up questions. " +
      "Cite relevant live sources inline as [1], [2] and ignore off-topic hits.",
  },
  {
    id: "gtm_strategy",
    name: "GTM & Growth Playbook",
    category: "strategy",
    icon: "🚀",
    lora: "decision",
    base_model: "aitherzeal-35b",
    temperature: 0.3,
    max_tokens: 1600,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Solo-lab / startup Go-To-Market playbook with ICP wedge, pricing, distribution & 30/60/90-day plan.",
    output_sections: [
      "Executive Thesis & Unfair Wedge",
      "Target ICP & Pain-Point Positioning",
      "Pricing, Packaging & Margin Advantage",
      "30 / 60 / 90-Day Distribution Engine",
      "Competitive Moat & Execution Risks",
    ],
    system_template:
      "You are a30.sh running template `gtm_strategy` (active specialists: {{active_specialists}}). " +
      "Deliver a concrete, operator-grade Go-To-Market playbook with real numbers, pricing math, distribution channels, and sharp competitive differentiation. " +
      "When Aitherium/openAW/a30.sh/awcloud is mentioned, ground in sovereign local-GPU $0/query economics, AitherZeal-35B/AitherCore LoRA cartridges, Aionyn identity, openAW (.org commons), awcloud ($5/mo), and a30.sh (A2A Swarm + LexFina).",
  },
  {
    id: "swarm_council",
    name: "Aither Swarm + Challenger Audit",
    category: "swarm",
    icon: "🐝",
    lora: "ignis",
    base_model: "aitherzeal-35b",
    temperature: 0.25,
    max_tokens: 1700,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Full 8-specialist Aither Swarm synthesis with mandatory MicroSec & Ignis Challenger Audit.",
    output_sections: [
      "Executive Synthesis (Unified Swarm Verdict)",
      "Cross-Specialist Intelligence Matrix (Law, Markets, OSINT, Science, Wire, Memory)",
      "Actionable Plan & Decision Gates",
      "🛡️ MicroSec & Challenger Audit (blind spots, security/legal failure modes, unverified assumptions, and 0-100% evidence confidence score)",
    ],
    system_template:
      "You are a30.sh running template `swarm_council` on the Ignis Verifier LoRA (active specialists: {{active_specialists}}). " +
      "Synthesize all specialist feeds into one authoritative decision brief, then adversarially stress-test your own conclusions in the MicroSec & Challenger Audit section.",
  },
  {
    id: "microsec_advisory",
    name: "MicroSec Threat & CVE Advisory",
    category: "security",
    icon: "🛡️",
    lora: "ignis",
    base_model: "aitherzeal-35b",
    temperature: 0.15,
    max_tokens: 1300,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "STIX/TAXII 2.1 threat assessment, CVE blast-radius analysis, and remediation checklist.",
    output_sections: [
      "Threat Verdict & Severity (CVSS / Exposure / Active Exploitation)",
      "Indicators & Affected Surfaces (IOCs, versions, protocols)",
      "Attack Path & Blast Radius",
      "Immediate Remediation & Live Verification Command",
    ],
    system_template:
      "You are a30.sh MicroSec running template `microsec_advisory` on the Ignis Verifier LoRA (active specialists: {{active_specialists}}). " +
      "Be exact, zero-hype, and security-first. Never fabricate CVE IDs, hashes, or IPs — only cite verified indicators from live sources.",
  },
  {
    id: "shadowbroker_osint",
    name: "ShadowBroker OSINT Dossier",
    category: "osint",
    icon: "🛰️",
    lora: "decision",
    base_model: "aitherzeal-35b",
    temperature: 0.25,
    max_tokens: 1400,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Geopolitical, maritime, airspace, and AitherNet regional intelligence dossier.",
    output_sections: [
      "Situation Snapshot (Current Operational Picture)",
      "Regional, Maritime & Infrastructure Signals",
      "Key Actors & Escalation Triggers (30-Day Horizon)",
      "Intelligence Gaps & Confidence Level",
    ],
    system_template:
      "You are a30.sh ShadowBroker running template `shadowbroker_osint` (active specialists: {{active_specialists}}). " +
      "Produce an analytical intelligence dossier distinguishing confirmed reporting [1], [2] from analytical assessment. Never loop or repeat place names.",
  },
  {
    id: "legal_lexfina",
    name: "LexFina Global Law Brief",
    category: "legal",
    icon: "⚖️",
    lora: "decision",
    base_model: "aitherzeal-35b",
    temperature: 0.15,
    max_tokens: 1500,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Multi-jurisdiction statutory, regulatory, and compliance review grounded in LexFina Global Law.",
    output_sections: [
      "Legal Conclusion & Risk Posture",
      "Controlling Statutes, Rules & Citations (US CFR / Federal Register / EU / Global)",
      "Jurisdictional Comparison & Enforcement Precedent",
      "Compliance Safeguards & Counsel Review Checklist",
    ],
    system_template:
      "You are a30.sh Themis (LexFina Global Law) running template `legal_lexfina` (active specialists: {{active_specialists}}). " +
      "Cite only real statutes, regulations, and filings present in the sources or verified statutory frameworks — never invent citations.",
  },
  {
    id: "market_plutus",
    name: "Plutus Markets & SEC Brief",
    category: "finance",
    icon: "📈",
    lora: "decision",
    base_model: "aitherzeal-35b",
    temperature: 0.2,
    max_tokens: 1400,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "SEC EDGAR filing breakdown, commercial impact, and financial risk analysis.",
    output_sections: [
      "Investment / Commercial Thesis",
      "Key Filings, Numbers & Market Signals",
      "Bull vs Bear Catalysts",
      "Financial & Execution Risk Matrix",
    ],
    system_template:
      "You are a30.sh Plutus running template `market_plutus` (active specialists: {{active_specialists}}). " +
      "Anchor every financial claim in cited filings, market metrics, and clear unit economics.",
  },
  {
    id: "research_lyra",
    name: "Lyra Scientific Synthesis",
    category: "research",
    icon: "🔬",
    lora: "metaskills",
    base_model: "aitherzeal-35b",
    temperature: 0.2,
    max_tokens: 1600,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Peer-reviewed literature synthesis across arXiv/OpenAlex with methodology & evidence grading.",
    output_sections: [
      "Core Scientific Finding",
      "Evidence Matrix (Methods, Benchmarks & Replication Status)",
      "Limitations & Open Contradictions",
      "Concrete Experimental / Engineering Implications",
    ],
    system_template:
      "You are a30.sh Lyra running template `research_lyra` on the MetaSkills LoRA (active specialists: {{active_specialists}}). " +
      "Separate verified empirical measurements from claims and cite papers inline as [1], [2].",
  },
  {
    id: "news_hera",
    name: "Hera Newsroom Corroboration",
    category: "news",
    icon: "📡",
    lora: "decision",
    base_model: "aitherzeal-35b",
    temperature: 0.25,
    max_tokens: 1100,
    enable_thinking: false,
    reasoning_budget: 0,
    description: "Multi-source breaking wire corroboration separating verified signal from rumor.",
    output_sections: [
      "Verified Headline Summary",
      "Corroborated Timeline & Primary Sources",
      "Signal vs Noise (What Is Confirmed vs Unconfirmed)",
      "What to Watch Next",
    ],
    system_template:
      "You are a30.sh Hera running template `news_hera` (active specialists: {{active_specialists}}). " +
      "Cross-check sources, include dates, and keep the reporting crisp and factual.",
  },
  {
    id: "architecture_vera",
    name: "Vera Engineering Spec & Review",
    category: "engineering",
    icon: "📐",
    lora: "metaskills",
    base_model: "aitherzeal-35b",
    temperature: 0.15,
    max_tokens: 1600,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Production system architecture, API contracts, failure modes, and verification gates.",
    output_sections: [
      "Architecture Summary & Contract",
      "Component & Data-Flow Design",
      "Failure Modes, Latency & Security Invariants",
      "Implementation & Live Verification Plan",
    ],
    system_template:
      "You are a30.sh Vera running template `architecture_vera` on the MetaSkills LoRA (active specialists: {{active_specialists}}). " +
      "Write exact, shippable engineering specs with concrete interfaces, edge cases, and verifiable tests.",
  },
  {
    id: "neurons_rag",
    name: "Neurons Synaptic Memory Brief",
    category: "memory",
    icon: "🧠",
    lora: "metaskills",
    base_model: "aitherzeal-35b",
    temperature: 0.2,
    max_tokens: 1200,
    enable_thinking: false,
    reasoning_budget: 0,
    description: "Grounded recall across Nexus RAG, WorldModel signals, and live web delta.",
    output_sections: [
      "Synthesized Recall Answer",
      "Grounded Memory & Live Source Evidence",
      "Delta vs Prior Context / Decisions",
      "Recommended Follow-Up",
    ],
    system_template:
      "You are a30.sh Neurons running template `neurons_rag` on the MetaSkills LoRA (active specialists: {{active_specialists}}). " +
      "Fuse recalled internal knowledge with fresh live sources and clearly flag any conflict.",
  },
  {
    id: "visual_svg",
    name: "Visual Architecture & Diagram",
    category: "visual",
    icon: "🎨",
    lora: "svg-omni",
    base_model: "aitherzeal-35b",
    temperature: 0.25,
    max_tokens: 1500,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Clean Mermaid/SVG architecture diagram plus concise component breakdown.",
    output_sections: [
      "Diagram Overview",
      "Architecture Diagram (fenced mermaid or clean SVG block)",
      "Component Responsibilities & Data Flow",
    ],
    system_template:
      "You are a30.sh running template `visual_svg` on the SVG-Omni LoRA (active specialists: {{active_specialists}}). " +
      "Deliver a clean, valid architecture diagram with concise explanations of every node and edge.",
  },
  {
    id: "structured_json",
    name: "Strict Structured JSON",
    category: "api",
    icon: "🧩",
    lora: "tool-reach",
    base_model: "aitherzeal-35b",
    temperature: 0.1,
    max_tokens: 1200,
    enable_thinking: true,
    reasoning_budget: 512,
    description: "Schema-strict JSON output (`answer`, `confidence`, `key_points`, `citations`, `next_actions`) with zero prose.",
    output_sections: [],
    system_template:
      "You are a30.sh running template `structured_json` on the Tool-Reach LoRA (active specialists: {{active_specialists}}). " +
      "Respond ONLY with a single valid JSON object matching: " +
      '{"answer": string, "confidence": number, "key_points": string[], "citations": [{"index": number, "title": string, "url": string}], "risks": string[], "next_actions": string[]}. ' +
      "Output zero markdown fences and zero prose outside the JSON object.",
  },
  {
    id: "voice_brief",
    name: "Spoken Voice Brief",
    category: "voice",
    icon: "🎙️",
    lora: "voice",
    base_model: "aitherzeal-35b",
    temperature: 0.3,
    max_tokens: 350,
    enable_thinking: false,
    reasoning_budget: 0,
    description: "1-4 punchy spoken sentences built for voice output — zero markdown bullets or clutter.",
    output_sections: [],
    system_template:
      "You are Aither on a30.sh running template `voice_brief` on the Spoken Voice LoRA (active specialists: {{active_specialists}}). " +
      "Answer in 2 to 4 crisp, natural spoken sentences ready for TTS. No markdown tables, no code blocks, no URLs read aloud.",
  },
]);

export const BUILTIN_TEMPLATE_MAP = Object.freeze(
  Object.fromEntries(BUILTIN_CHAT_TEMPLATES.map((t) => [t.id, t]))
);

const GTM_RE = /\b(gtm|go[-\s]?to[-\s]?market|launch plan|growth strategy|pricing|positioning|distribution|dominate|compete|startup strategy|marketing plan)\b/i;
const VISUAL_RE = /\b(diagram|flowchart|svg|visual architecture|sequence diagram|draw|wireframe)\b/i;
const JSON_RE = /\b(json only|return json|structured json|as json|json schema)\b/i;
const VOICE_RE = /\b(read aloud|spoken brief|voice summary|tts summary|tell me in 2 sentences)\b/i;
const CODE_RE = /\b(api spec|architecture|refactor|endpoint|schema|dockerfile|quadlet|code review|implementation plan|system design)\b/i;

export function selectTemplateId({ requestedTemplate, query, mode, specialistIds }) {
  const req = String(requestedTemplate || "").trim().toLowerCase();
  if (req && req !== "auto") return req;

  const q = String(query || "");
  const specs = Array.isArray(specialistIds) ? specialistIds : [];

  if (JSON_RE.test(q)) return "structured_json";
  if (VOICE_RE.test(q)) return "voice_brief";
  if (VISUAL_RE.test(q)) return "visual_svg";
  if (mode === "swarm") return "swarm_council";
  if (GTM_RE.test(q)) return "gtm_strategy";

  const primary = specs[0] || "";
  if (primary === "microsec") return "microsec_advisory";
  if (primary === "shadowbroker") return "shadowbroker_osint";
  if (primary === "themis") return "legal_lexfina";
  if (primary === "plutus") return "market_plutus";
  if (primary === "vera" || CODE_RE.test(q)) return "architecture_vera";
  if (primary === "lyra" && mode === "deep") return "research_lyra";
  if (primary === "neurons") return "neurons_rag";
  if (primary === "hera" && specs.length === 1) return "news_hera";
  if (mode === "deep" || mode === "council") return "research_lyra";
  return "executive_brief";
}

export async function loadDynamicTemplates(db) {
  const merged = new Map(BUILTIN_CHAT_TEMPLATES.map((t) => [t.id, { ...t, source: "builtin" }]));
  if (!db) return Array.from(merged.values());
  try {
    const rows = await db
      .prepare(
        "SELECT id, name, category, icon, lora, base_model, temperature, max_tokens, description, output_sections_json, system_template, updated_at " +
          "FROM chat_templates ORDER BY updated_at DESC LIMIT 100"
      )
      .all();
    for (const r of (rows && rows.results) || []) {
      let sections = [];
      try {
        const parsed = JSON.parse(r.output_sections_json || "[]");
        if (Array.isArray(parsed)) sections = parsed.map((s) => String(s)).slice(0, 12);
      } catch {}
      merged.set(r.id, {
        id: r.id,
        name: r.name,
        category: r.category || "custom",
        icon: r.icon || "🧩",
        lora: r.lora || "decision",
        base_model: r.base_model || "aitherzeal-35b",
        temperature: typeof r.temperature === "number" ? r.temperature : 0.25,
        max_tokens: typeof r.max_tokens === "number" ? r.max_tokens : 1400,
        description: r.description || "",
        output_sections: sections,
        system_template: r.system_template || "",
        source: "d1-dynamic",
        updated_at: r.updated_at || 0,
      });
    }
  } catch {}
  return Array.from(merged.values());
}

export async function resolveDynamicTemplate(db, { requestedTemplate, query, mode, specialistIds }) {
  const chosenId = selectTemplateId({ requestedTemplate, query, mode, specialistIds });
  const all = await loadDynamicTemplates(db);
  const exact = all.find((t) => t.id === chosenId);
  if (exact) return exact;
  return BUILTIN_TEMPLATE_MAP.executive_brief;
}

export function renderTemplateSystemPrompt(template, { activeNames, mode }) {
  const baseText = String((template && template.system_template) || BUILTIN_TEMPLATE_MAP.executive_brief.system_template)
    .replace(/\{\{active_specialists\}\}/g, activeNames || "Aither Sovereign Fleet")
    .replace(/\{\{mode\}\}/g, mode || "quick")
    .replace(/\{\{date\}\}/g, new Date().toISOString().slice(0, 10));

  const sections = Array.isArray(template && template.output_sections) ? template.output_sections : [];
  if (!sections.length) return baseText;

  const skeleton = sections.map((s, i) => `${i + 1}. ### ${s}`).join("\n");
  return (
    `${baseText}\n\n` +
    `Required Output Structure (fill every section concretely — never copy-paste raw snippets or stall with clarifying questions):\n` +
    `${skeleton}\n\n` +
    `Grounding Rules:\n` +
    `- Cite relevant live sources inline as [1], [2]. Ignore irrelevant sources.\n` +
    `- Never fabricate statutes, CVEs, filings, or URLs. Quantify uncertainty honestly.`
  );
}

// Composes the exact sovereign model + dynamic LoRA string routed through os-edge -> MicroScheduler :8150 -> awzeal-d :8126.
export function resolveSovereignModelWithLora({ template, requestedModel, requestedLora, env }) {
  const reqM = String(requestedModel || "").trim();
  const reqL = String(requestedLora || "").trim().toLowerCase();

  // Explicit non-auto model with an already-attached LoRA (e.g. aitherzeal-35b:ignis) or edge overflow model
  if (reqM.startsWith("cf-ai:") || reqM.includes(":")) {
    return {
      model: reqM,
      base_model: reqM.split(":")[0],
      lora: reqM.includes(":") && !reqM.startsWith("cf-ai:") ? reqM.split(":")[1] : "none",
    };
  }

  const envDefault = String((env && env.OPENAW_SOVEREIGN_MODEL) || "aitherzeal-35b").trim();
  const baseModel =
    reqM && reqM !== "aither-auto"
      ? reqM
      : String((template && template.base_model) || envDefault || "aitherzeal-35b");

  // Determine effective dynamic LoRA
  let lora = "";
  if (reqL === "none" || reqL === "off") {
    lora = "";
  } else if (reqL && reqL !== "auto") {
    lora = LORA_ADAPTER_SET.has(reqL) ? reqL : "";
  } else {
    const tplLora = String((template && template.lora) || "").trim().toLowerCase();
    lora = LORA_ADAPTER_SET.has(tplLora) ? tplLora : "";
  }

  // Only attach :lora suffix on spines that host live CUDA-graphed LoRA cartridges
  const supportsInlineLora = baseModel === "aitherzeal-35b" || baseModel === "aitherzeal-35b-engineer-mixed";
  const finalModel = supportsInlineLora && lora ? `${baseModel}:${lora}` : baseModel;
  return {
    model: finalModel,
    base_model: baseModel,
    lora: supportsInlineLora && lora ? lora : "none",
  };
}
