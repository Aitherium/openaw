(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function decodeUrlEntities(str) {
    let out = String(str == null ? "" : str);
    const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", colon: ":", tab: "\t", newline: "\n", nbsp: " ", sol: "/", bsol: "\\" };
    for (let pass = 0; pass < 2; pass++) {
      const next = out.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);?/g, (m, ent) => {
        if (ent[0] === "#") {
          const hex = ent[1] === "x" || ent[1] === "X";
          const code = parseInt(hex ? ent.slice(2) : ent.slice(1), hex ? 16 : 10);
          if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
          try { return String.fromCodePoint(code); } catch (_) { return ""; }
        }
        const k = ent.toLowerCase();
        return Object.prototype.hasOwnProperty.call(named, k) ? named[k] : m;
      });
      if (next === out) break;
      out = next;
    }
    return out;
  }

  function safeHttpUrl(raw, fallback = "#") {
    if (window.OpenAWMarkdown && typeof window.OpenAWMarkdown.safeHttpUrl === "function") {
      return window.OpenAWMarkdown.safeHttpUrl(raw, fallback);
    }
    if (raw == null) return fallback;
    const rawTrimmed = String(raw).trim();
    if (!rawTrimmed || /\s|["']/.test(rawTrimmed) || /%00|&#0+(?![0-9])|&#x0+(?![0-9a-f])/i.test(rawTrimmed)) return fallback;
    const decoded = decodeUrlEntities(rawTrimmed);
    const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, "").toLowerCase();
    const trimmed = decoded.replace(/[\u0000-\u001f\u007f]+/g, "").trim();
    if (!compact || !trimmed || /\s|["']/.test(trimmed) || /%00|&#0+(?![0-9])|&#x0+(?![0-9a-f])/i.test(trimmed)) return fallback;
    if (/^(?:javascript|vbscript|data|file|blob):/i.test(compact)) return fallback;
    if (trimmed.startsWith("/")) {
      if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.split(/[?#]/)[0].includes(":")) return fallback;
      try {
        const u = new URL(trimmed, "https://openaw.invalid");
        return u.origin === "https://openaw.invalid" ? trimmed : fallback;
      } catch (_) {
        return fallback;
      }
    }
    if (!/^https?:\/\//i.test(compact) || !/^https?:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(trimmed)) return fallback;
    try {
      const u = new URL(trimmed);
      return ((u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password) ? trimmed : fallback;
    } catch (_) {}
    return fallback;
  }

  async function apiJson(url, opts = {}) {
    const method = String((opts && opts.method) || "GET").toUpperCase();
    const headers = Object.assign({}, (opts && opts.headers) || {});
    if (method !== "GET" && method !== "HEAD") {
      headers["x-openaw-csrf"] = "1";
    }
    const res = await fetch(url, Object.assign({}, opts, { headers }));
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const data = ct.includes("application/json") ? await res.json() : await res.text();
    return { ok: res.ok, status: res.status, data };
  }

  const VALID_TABS = new Set(["radar", "law", "osint", "ontology", "audit", "kb"]);
  let ontologyAutoRan = false;

  function activateTab(target, updateHash = true) {
    const tab = VALID_TABS.has(target) ? target : "radar";
    document.querySelectorAll(".gd-tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      if (on && typeof b.scrollIntoView === "function") {
        try { b.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); } catch (_) {}
      }
    });
    document.querySelectorAll(".gd-mob-item[data-tab], .gd-mob-pop [data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    const more = document.querySelector(".gd-mob-more");
    if (more) {
      const hasMoreTab = ["osint", "audit", "kb"].includes(tab);
      const sum = more.querySelector("summary");
      if (sum) sum.classList.toggle("active", hasMoreTab);
    }
    document.querySelectorAll(".gd-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `panel-${tab}`);
    });
    if (updateHash) {
      const nextHash = tab === "radar" ? "" : `#${tab}`;
      if (location.hash !== nextHash) {
        try { history.replaceState(null, "", nextHash || location.pathname); } catch (_) {}
      }
    }
    if (tab === "ontology" && !ontologyAutoRan) {
      ontologyAutoRan = true;
      runOntologyQuery($("inp-ont-q").value.trim() || "501c3 opportunities");
    }
  }

  function syncTabFromHash() {
    const raw = (location.hash || "").replace(/^#/, "").trim().toLowerCase();
    activateTab(VALID_TABS.has(raw) ? raw : "radar", false);
  }

  // Tab switching (top bar + mobile bottom bar + More menu)
  document.querySelectorAll(".gd-tab, [data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activateTab(btn.dataset.tab, true);
      document.querySelectorAll("details.gd-mob-more[open], details.gd-apps-menu[open]").forEach((d) => d.removeAttribute("open"));
    });
  });
  document.addEventListener("click", (ev) => {
    document.querySelectorAll("details.gd-mob-more[open], details.gd-apps-menu[open]").forEach((d) => {
      if (!d.contains(ev.target)) d.removeAttribute("open");
    });
  });
  window.addEventListener("hashchange", syncTabFromHash);

  // Boot status, KB, Ossie YAML, and MCP tool list
  async function boot() {
    const [st, kb, yamlRes] = await Promise.all([
      apiJson("/api/grantdesk/status"),
      apiJson("/api/grantdesk/kb?limit=25"),
      fetch("/api/grantdesk/ontology?format=yaml").then((r) => r.text()).catch(() => "")
    ]);
    if (st.ok && st.data && st.data.agent) {
      $("st-agent").textContent = `${st.data.agent.name} · ${st.data.kb_cards || 0} KB cards`;
    }
    if (kb.ok && kb.data && Array.isArray(kb.data.cards)) {
      renderKb(kb.data.cards);
    }
    $("out-ont-yaml").textContent = yamlRes || "Unable to load Ossie YAML.";
    const tools = [
      "law_jurisdictions", "law_find_provision", "law_read", "law_compare_dates",
      "law_search", "law_resolve_citations", "osint_news", "osint_telemetry",
      "grant_search_opportunities", "grant_verify_nonprofit", "grant_funder_dossier",
      "grant_run_investigation", "grant_audit_draft", "grant_knowledge_search",
      "grant_ontology_inspect", "grant_ontology_query", "vesta_profile"
    ];
    $("out-mcp-tools").innerHTML = tools.map((t) => `<li>${esc(t)}</li>`).join("");
  }

  function renderKb(cards) {
    const el = $("out-kb");
    if (!cards.length) {
      el.innerHTML = `<div class="gd-item">No knowledge base cards matched.</div>`;
      return;
    }
    el.innerHTML = cards
      .map(
        (c) => `
      <div class="gd-item">
        <div class="gd-item-title">${esc(c.title)}</div>
        <div class="gd-item-meta">
          <span class="gd-pill gd-pill-ok">${esc(c.category)}</span>
          <span class="gd-pill">${esc(c.jurisdiction || "global")}</span>
          <span>${esc(c.license || "CC0-1.0")}</span>
        </div>
        <p class="gd-muted" style="margin:6px 0 0">${esc(c.snippet || "")}</p>
      </div>`
      )
      .join("");
  }

  // 1. Grants.gov Opportunities
  $("form-opps").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("inp-opp-q").value.trim();
    const elig = $("inp-opp-elig").value.trim();
    const out = $("out-opps");
    out.innerHTML = `<div class="gd-item">Searching Grants.gov &amp; Federal Register…</div>`;
    const res = await apiJson(`/api/grantdesk/opportunities?q=${encodeURIComponent(q)}&eligibility_code=${encodeURIComponent(elig)}&limit=10`);
    const opps = (res.data && res.data.grants_gov && res.data.grants_gov.opportunities) || [];
    if (!opps.length) {
      out.innerHTML = `<div class="gd-item">No matching posted opportunities (${esc((res.data && res.data.grants_gov && res.data.grants_gov.error) || "0 hits")}).</div>`;
      return;
    }
    out.innerHTML = opps
      .map(
        (o) => `
      <div class="gd-item">
        <div class="gd-item-title"><a href="${esc(safeHttpUrl(o.url))}" target="_blank" rel="noopener noreferrer">${esc(o.title || o.number)}</a></div>
        <div class="gd-item-meta">
          <span class="gd-pill gd-pill-ok">${esc(o.status || "open")}</span>
          <span>${esc(o.agency)} · #${esc(o.number)} · Close: ${esc(o.close_date || "n/a")}</span>
        </div>
      </div>`
      )
      .join("");
  });

  // 2. Nonprofit EIN verification
  $("form-ein").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ein = $("inp-ein").value.trim();
    const out = $("out-ein");
    out.innerHTML = `<div class="gd-item">Checking IRS / ProPublica standing…</div>`;
    const res = await apiJson(`/api/grantdesk/nonprofit/${encodeURIComponent(ein)}`);
    const org = res.data && res.data.organization;
    if (!org) {
      out.innerHTML = `<div class="gd-item">${esc((res.data && res.data.error) || "Organization not found.")}</div>`;
      return;
    }
    const pill = org.is_501c3
      ? `<span class="gd-pill gd-pill-ok">501(c)(3) VERIFIED</span>`
      : `<span class="gd-pill gd-pill-warn">SUBSECTION ${esc(org.subsection_code || "?")}</span>`;
    out.innerHTML = `
      <div class="gd-item">
        <div class="gd-item-title"><a href="${esc(safeHttpUrl(org.url))}" target="_blank" rel="noopener noreferrer">${esc(org.name)}</a></div>
        <div class="gd-item-meta">${pill} EIN ${esc(org.ein)} · ${esc(org.city)}, ${esc(org.state)} · NTEE ${esc(org.ntee_code || "n/a")} · Filings: ${esc(org.filing_count)}</div>
      </div>`;
  });

  // 3. Funder dossier
  $("form-funders").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("inp-funder-q").value.trim();
    const st = $("inp-funder-state").value.trim();
    const out = $("out-funders");
    out.innerHTML = `<div class="gd-item">Querying ProPublica 990-PF &amp; USAspending…</div>`;
    const res = await apiJson(`/api/grantdesk/funders?q=${encodeURIComponent(q)}&state=${encodeURIComponent(st)}&limit=6`);
    const fnds = (res.data && res.data.foundations_990 && res.data.foundations_990.organizations) || [];
    const awds = (res.data && res.data.federal_awards && res.data.federal_awards.awards) || [];
    const html = [
      ...fnds.map((f) => `<div class="gd-item"><div class="gd-item-title"><a href="${esc(safeHttpUrl(f.url))}" target="_blank" rel="noopener noreferrer">${esc(f.name)}</a></div><div class="gd-item-meta"><span class="gd-pill">990</span> EIN ${esc(f.ein)} · ${esc(f.city)}, ${esc(f.state)}</div></div>`),
      ...awds.map((a) => `<div class="gd-item"><div class="gd-item-title">${esc(a.recipient)}</div><div class="gd-item-meta"><span class="gd-pill gd-pill-ok">USAspending</span> ${esc(a.agency)} · $${Number(a.amount || 0).toLocaleString()} · ALN ${esc(a.aln || "n/a")}</div></div>`)
    ].join("");
    out.innerHTML = html || `<div class="gd-item">No funders or awards returned.</div>`;
  });

  // 4. Global Law Find
  $("form-law-find").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("inp-law-q").value.trim();
    const jur = $("inp-law-jur").value.trim();
    const out = $("out-law-find");
    out.innerHTML = `<div class="gd-item">Querying Global Law corpus…</div>`;
    const qs = new URLSearchParams({ q });
    if (jur) qs.set("jurisdiction", jur);
    const res = await apiJson(`/api/law/find?${qs.toString()}`);
    out.innerHTML = `<pre class="gd-pre">${esc(JSON.stringify(res.data, null, 2))}</pre>`;
  });

  // 5. Global Law Citation Verifier
  $("form-law-cite").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("inp-law-text").value.trim();
    const date = $("inp-law-date").value.trim();
    $("out-law-cite").textContent = "Resolving statutory citations against lexifina/global-law…";
    const res = await apiJson("/api/law/resolve-citations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, date: date || null })
    });
    $("out-law-cite").textContent = JSON.stringify(res.data, null, 2);
  });

  // 6. ShadowBroker OSINT
  $("form-osint").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("inp-osint-q").value.trim();
    const kind = $("sel-osint-kind").value;
    const out = $("out-osint");
    out.innerHTML = `<div class="gd-item">Scanning ShadowBroker (${esc(kind)})…</div>`;
    const res = await apiJson(`/api/osint/${encodeURIComponent(kind)}?q=${encodeURIComponent(q)}&limit=10`);
    const rows = (res.data && res.data.results) || [];
    if (!rows.length) {
      out.innerHTML = `<div class="gd-item">No live leads returned (${esc((res.data && res.data.error) || "0 hits")}).</div>`;
      return;
    }
    out.innerHTML = rows
      .map(
        (r) => `
      <div class="gd-item">
        <div class="gd-item-title">${r.link ? `<a href="${esc(safeHttpUrl(r.link))}" target="_blank" rel="noopener noreferrer">${esc(r.title || r.label)}</a>` : esc(r.title || r.label)}</div>
        <div class="gd-item-meta">
          <span class="gd-pill gd-pill-warn">LEAD — VERIFY SOURCE</span>
          <span>${esc(r.source || r.type || "OSINT")} ${r.time ? `· ${esc(r.time)}` : ""}</span>
        </div>
      </div>`
      )
      .join("");
  });

  // 7. Auto Ontology Query
  async function runOntologyQuery(q) {
    const out = $("out-ont-query");
    out.innerHTML = `<div class="gd-item">Running semantic pre-flight…</div>`;
    const res = await apiJson(`/api/grantdesk/ontology/query?q=${encodeURIComponent(q)}`);
    const d = res.data || {};
    const terms = d.terms || d.matched_terms || [];
    const sqls = d.verified_sql_templates || [];
    const pill = d.answerable
      ? `<span class="gd-pill gd-pill-ok">ANSWERABLE (${terms.length} terms)</span>`
      : `<span class="gd-pill gd-pill-warn">OUT OF ONTOLOGY SCOPE</span>`;
    out.innerHTML = `
      <div class="gd-item">
        <div class="gd-item-title">${pill}</div>
        <div class="gd-item-meta">Model: ${esc((d.model && d.model.name) || "grantdesk_nonprofit_ontology")}</div>
      </div>
      ${terms.map((t) => `<div class="gd-item"><div class="gd-item-title">${esc(t.name)} (<code>${esc(t.id)}</code>)</div><div class="gd-item-meta">Tables: ${esc((t.mapped_tables || []).join(", "))}</div><p class="gd-muted" style="margin:4px 0 0">${esc(t.description || "")}</p></div>`).join("")}
      ${sqls.map((s) => `<div class="gd-item"><div class="gd-item-title">Verified SQL: ${esc(s.attribute)}</div><pre class="gd-pre">${esc(s.sql)}</pre></div>`).join("")}`;
  }

  $("form-ont-query").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("inp-ont-q").value.trim();
    ontologyAutoRan = true;
    await runOntologyQuery(q);
  });

  // 8. Compliance Audit Gate
  $("form-audit").addEventListener("submit", async (e) => {
    e.preventDefault();
    const md = $("inp-audit-md").value;
    const maxW = Number($("inp-audit-words").value || 0) || null;
    const out = $("out-audit");
    out.innerHTML = `<div class="gd-item">Running Vesta adversarial compliance audit…</div>`;
    const res = await apiJson("/api/grantdesk/audit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draft_markdown: md, max_words: maxW })
    });
    const d = res.data || {};
    const cls = d.verdict === "READY_FOR_HUMAN_SIGN_OFF" ? "gd-pill-ok" : d.verdict === "BLOCKED" ? "gd-pill-bad" : "gd-pill-warn";
    out.innerHTML = `
      <div class="gd-item">
        <div class="gd-item-title"><span class="gd-pill ${cls}">${esc(d.verdict || "ERROR")}</span> ${esc((d.decision_card && d.decision_card.summary) || "")}</div>
        <div class="gd-item-meta">Words: ${esc(d.word_count)} · Citations: ${esc((d.extracted_citations || []).join(", ") || "none")} · PII Clean: ${esc(d.pii_clean)}</div>
      </div>
      ${(d.blockers || []).map((b) => `<div class="gd-item"><span class="gd-pill gd-pill-bad">BLOCKER</span> ${esc(b)}</div>`).join("")}
      ${(d.warnings || []).map((w) => `<div class="gd-item"><span class="gd-pill gd-pill-warn">WARNING</span> ${esc(w)}</div>`).join("")}
      ${(d.applicant_data_gaps || []).map((g) => `<div class="gd-item"><span class="gd-pill">DATA GAP</span> ${esc(g)}</div>`).join("")}`;
  });

  // 9. KB search
  $("form-kb").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("inp-kb-q").value.trim();
    const res = await apiJson(`/api/grantdesk/kb?q=${encodeURIComponent(q)}&limit=25`);
    renderKb((res.data && res.data.cards) || []);
  });

  syncTabFromHash();
  boot();
})();
