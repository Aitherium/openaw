// openAW Developer Portal — Interactive OpenAPI 3.1 & MCP Tool Explorer
// Strict CSP compliant: zero inline scripts, zero inline event handlers.
(function () {
  "use strict";

  const CATEGORIES = [
    { id: "all", label: "All" },
    { id: "projects", label: "Worlds & Projects", test: (p) => /^\/api\/(projects|invites|channels|threads)/.test(p) },
    { id: "docs-tasks", label: "Docs & Tasks", test: (p) => /\/(docs|tasks|milestones|aitherone|wiki)/.test(p) },
    { id: "publish", label: "Publish & Apps", test: (p) => /^\/api\/(studio|wfp|store|apps|plugins|workforce)/.test(p) },
    { id: "github", label: "GitHub & Dev", test: (p) => /github|awflow|gidora|dev|edge-runtime/.test(p) },
    { id: "mcp", label: "MCP & Search", test: (p) => /^\/(mcp|api\/(search|research|recall|exa|mcp))/.test(p) },
    { id: "auth", label: "Auth & Identity", test: (p) => /^\/api\/(config|me|tokens|zeroauthy|enterprise|mesh)/.test(p) },
    { id: "social", label: "Social & Realtime", test: (p) => /discord|realtime|chat|blogs|crm|gtm|signx|grants/.test(p) },
  ];

  let allEndpoints = [];
  let activeCategory = "all";
  let queryText = "";

  function copyText(text, btn) {
    const done = () => {
      if (!btn) return;
      if (!btn.dataset.copyLabel) btn.dataset.copyLabel = btn.textContent || "Copy";
      if (btn._copyTimer) clearTimeout(btn._copyTimer);
      btn.textContent = "Copied";
      btn._copyTimer = setTimeout(() => {
        btn.textContent = btn.dataset.copyLabel || "Copy";
        btn._copyTimer = 0;
      }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => {});
      return;
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(ta);
      if (copied) done();
    } catch (_) {}
  }

  function makeCurlSnippet(method, path, isPublic) {
    const base = window.location.origin || "https://www.openaw.org";
    const resolved = path.replace(/\{slug\}/g, "acme-sdk").replace(/\{[^}]+\}/g, "id_123");
    const lines = [`curl -fsS -X ${method.toUpperCase()} "${base}${resolved}" \\`];
    if (!isPublic) {
      lines.push(`  -H "Authorization: Bearer $OPENAW_TOKEN" \\`);
    }
    lines.push(`  -H "User-Agent: my-dev-tool/1.0"${["POST", "PATCH", "PUT"].includes(method.toUpperCase()) ? " \\" : ""}`);
    if (["POST", "PATCH", "PUT"].includes(method.toUpperCase())) {
      lines.push(`  -H "Content-Type: application/json" \\`);
      lines.push(`  -d '{}'`);
    }
    return lines.join("\n");
  }

  function renderFilters() {
    const wrap = document.getElementById("devEpFilters");
    if (!wrap) return;
    wrap.replaceChildren();
    for (const cat of CATEGORIES) {
      const active = cat.id === activeCategory;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dev-flt" + (active ? " on" : "");
      b.setAttribute("aria-pressed", active ? "true" : "false");
      b.textContent = cat.label;
      b.addEventListener("click", () => {
        activeCategory = cat.id;
        renderFilters();
        renderEndpoints();
      });
      wrap.appendChild(b);
    }
  }

  function renderEndpoints() {
    const list = document.getElementById("devEpList");
    const countEl = document.getElementById("devEpCount");
    if (!list) return;

    const cat = CATEGORIES.find((c) => c.id === activeCategory) || CATEGORIES[0];
    const q = queryText.trim().toLowerCase();
    const filtered = allEndpoints.filter((ep) => {
      if (cat.test && !cat.test(ep.path)) return false;
      if (!q) return true;
      return ep.path.toLowerCase().includes(q) || ep.method.toLowerCase().includes(q) || ep.summary.toLowerCase().includes(q);
    });

    if (countEl) {
      countEl.textContent = `${filtered.length} / ${allEndpoints.length} operations`;
    }

    list.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "dev-card dev-empty-state";
      const p = document.createElement("p");
      p.textContent = q
        ? `No endpoints match "${queryText.trim()}" in ${cat.label}.`
        : "No endpoints match your filter.";
      empty.appendChild(p);
      if (activeCategory !== "all" || q) {
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "dev-btn";
        resetBtn.textContent = "Reset filters";
        resetBtn.addEventListener("click", () => {
          activeCategory = "all";
          queryText = "";
          const searchInput = document.getElementById("devEpSearch");
          if (searchInput) searchInput.value = "";
          renderFilters();
          renderEndpoints();
        });
        empty.appendChild(resetBtn);
      }
      list.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const ep of filtered.slice(0, 120)) {
      const det = document.createElement("details");
      det.className = "dev-ep";

      const sum = document.createElement("summary");
      const mPill = document.createElement("span");
      mPill.className = `dev-pill m-${ep.method.toLowerCase()}`;
      mPill.textContent = ep.method.toUpperCase();

      const pCode = document.createElement("span");
      pCode.className = "dev-ep-path";
      pCode.textContent = ep.path;

      const sSpan = document.createElement("span");
      sSpan.className = "dev-ep-sum";
      sSpan.textContent = ep.summary;

      sum.appendChild(mPill);
      sum.appendChild(pCode);
      sum.appendChild(sSpan);
      det.appendChild(sum);

      const body = document.createElement("div");
      body.className = "dev-ep-body";

      const desc = document.createElement("p");
      desc.textContent = ep.summary || "openAW API operation";
      body.appendChild(desc);

      const meta = document.createElement("div");
      const authPill = document.createElement("span");
      authPill.className = "dev-pill";
      authPill.textContent = ep.isPublic ? "Public (no auth required)" : "Bearer Auth (oaw_pat_ or adk login)";
      meta.appendChild(authPill);
      body.appendChild(meta);

      const snippet = makeCurlSnippet(ep.method, ep.path, ep.isPublic);
      const codeBox = document.createElement("div");
      codeBox.className = "dev-code";
      const hd = document.createElement("div");
      hd.className = "dev-code-hd";
      const lbl = document.createElement("span");
      lbl.textContent = "curl example";
      const cp = document.createElement("button");
      cp.type = "button";
      cp.className = "dev-copy";
      cp.textContent = "Copy";
      cp.setAttribute("aria-label", `Copy curl example for ${ep.method.toUpperCase()} ${ep.path}`);
      cp.addEventListener("click", () => copyText(snippet, cp));
      hd.appendChild(lbl);
      hd.appendChild(cp);

      const pre = document.createElement("pre");
      pre.setAttribute("tabindex", "0");
      const code = document.createElement("code");
      code.textContent = snippet;
      pre.appendChild(code);

      codeBox.appendChild(hd);
      codeBox.appendChild(pre);
      body.appendChild(codeBox);
      det.appendChild(body);
      frag.appendChild(det);
    }
    list.appendChild(frag);
  }

  function renderMcpTools(tools) {
    const grid = document.getElementById("devMcpList");
    const stat = document.getElementById("statMcp");
    if (stat) stat.textContent = String(tools.length || 0);
    if (!grid) return;
    grid.replaceChildren();
    if (!tools.length) {
      const empty = document.createElement("div");
      empty.className = "dev-card";
      const p = document.createElement("p");
      p.textContent = "No MCP tools reported by /api/openapi.json yet.";
      empty.appendChild(p);
      grid.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const t of tools) {
      const card = document.createElement("div");
      card.className = "dev-mcp-item";
      const nm = document.createElement("code");
      nm.textContent = t.name || "";
      const tl = document.createElement("span");
      tl.textContent = `${t.title || ""}${t.readOnly ? " · read-only" : ""}`;
      card.appendChild(nm);
      card.appendChild(tl);
      frag.appendChild(card);
    }
    grid.appendChild(frag);
  }

  async function loadOpenApi() {
    const countEl = document.getElementById("devEpCount");
    const list = document.getElementById("devEpList");
    if (countEl) countEl.textContent = "Loading…";
    try {
      const res = await fetch("/api/openapi.json", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const spec = await res.json();
      const paths = (spec && spec.paths) || {};
      const out = [];
      for (const [path, ops] of Object.entries(paths)) {
        if (!ops || typeof ops !== "object") continue;
        for (const method of ["get", "post", "put", "patch", "delete"]) {
          const op = ops[method];
          if (!op || typeof op !== "object") continue;
          const isPublic = Array.isArray(op.security) && op.security.length === 0;
          out.push({
            method,
            path,
            summary: String(op.summary || ""),
            isPublic,
          });
        }
      }
      allEndpoints = out;
      const statEp = document.getElementById("statEndpoints");
      if (statEp) statEp.textContent = String(out.length);
      renderFilters();
      renderEndpoints();

      const mcpTools = (spec && spec["x-mcp"] && Array.isArray(spec["x-mcp"].tools)) ? spec["x-mcp"].tools : [];
      renderMcpTools(mcpTools);
    } catch (err) {
      if (countEl) countEl.textContent = "Unavailable";
      if (list) {
        list.replaceChildren();
        const box = document.createElement("div");
        box.className = "dev-card dev-empty-state";
        const p = document.createElement("p");
        p.textContent = "Could not load /api/openapi.json. Check your connection or open the schema directly.";
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "dev-btn";
        retry.textContent = "Retry";
        retry.addEventListener("click", () => loadOpenApi());
        box.appendChild(p);
        box.appendChild(retry);
        list.appendChild(box);
      }
    }
  }

  function bindUi() {
    const themeBtn = document.getElementById("devThemeBtn");
    if (themeBtn) {
      themeBtn.setAttribute("aria-expanded", "false");
      themeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (window.OpenAWThemes && typeof window.OpenAWThemes.openPicker === "function") {
          window.OpenAWThemes.openPicker(themeBtn);
        }
      });
    }

    document.querySelectorAll("[data-copy-prev]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = btn.closest(".dev-code");
        const code = box && box.querySelector("code");
        if (code) copyText(code.textContent || "", btn);
      });
    });

    const searchInput = document.getElementById("devEpSearch");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        queryText = searchInput.value || "";
        renderEndpoints();
      });
    }

    const tocLinks = Array.from(document.querySelectorAll(".dev-toc a[href^='#']"));
    if (tocLinks.length && typeof IntersectionObserver !== "undefined") {
      const byId = new Map(tocLinks.map((a) => [a.getAttribute("href").slice(1), a]));
      const io = new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            tocLinks.forEach((l) => {
              l.classList.remove("on");
              l.removeAttribute("aria-current");
            });
            const hit = byId.get(en.target.id);
            if (hit) {
              hit.classList.add("on");
              hit.setAttribute("aria-current", "true");
            }
          }
        }
      }, { rootMargin: "-18% 0px -70% 0px" });
      byId.forEach((_, id) => {
        const sec = document.getElementById(id);
        if (sec) io.observe(sec);
      });
    }

    loadOpenApi();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindUi, { once: true });
  } else {
    bindUi();
  }
})();
