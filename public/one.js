(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const VALID_TABS = new Set(["notebooks", "sheets", "slides", "databases", "proposals", "graph"]);
  const urlParams = new URLSearchParams(location.search || "");
  const initialProject = (urlParams.get("project") || "aitherium").toLowerCase().replace(/[^a-z0-9-]/g, "") || "aitherium";

  const STATE = {
    project: initialProject,
    docs: [],
    activeDocId: null,
    docPreview: false,
    sheets: [],
    activeSheet: null,
    selectedCell: "A1",
    decks: [],
    activeDeck: null,
    activeSlideIdx: 0,
    presenterOpen: false,
    databases: [],
    activeDbId: null,
    activeDbCols: [],
    proposals: [],
    propFilter: ""
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = $("one-toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 4500);
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, opts);
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const data = ct.includes("application/json") ? await res.json() : await res.text();
    return { ok: res.ok, status: res.status, data };
  }

  // ── Client-side deterministic formula mirror (instant feedback before Save) ──
  function colLetters(idx) {
    let n = idx;
    let out = "";
    while (n >= 0) {
      out = String.fromCharCode(65 + (n % 26)) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  }
  function lettersToCol(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }
  function expandRange(a, b) {
    const ma = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/i.exec(a);
    const mb = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/i.exec(b);
    if (!ma || !mb) return [];
    const c1 = Math.min(lettersToCol(ma[1].toUpperCase()), lettersToCol(mb[1].toUpperCase()));
    const c2 = Math.max(lettersToCol(ma[1].toUpperCase()), lettersToCol(mb[1].toUpperCase()));
    const r1 = Math.min(Number(ma[2]), Number(mb[2]));
    const r2 = Math.max(Number(ma[2]), Number(mb[2]));
    const out = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(`${colLetters(c)}${r}`);
    return out;
  }
  function toNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    const s = String(v ?? "").trim().replace(/[$,%\s]/g, "");
    if (!s) return 0;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  function splitArgs(raw) {
    const out = [];
    let cur = "", d = 0, q = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '"') { q = !q; cur += ch; }
      else if (!q && ch === "(") { d++; cur += ch; }
      else if (!q && ch === ")") { d = Math.max(0, d - 1); cur += ch; }
      else if (!q && d === 0 && ch === ",") { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    if (cur.trim() !== "") out.push(cur.trim());
    return out;
  }
  function evalArith(s) {
    const toks = [];
    let i = 0;
    while (i < s.length) {
      if (/\s/.test(s[i])) { i++; continue; }
      if ("+-*/()".includes(s[i])) { toks.push({ t: s[i++] }); continue; }
      if (/[0-9.]/.test(s[i])) {
        let num = "";
        while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
        toks.push({ t: "n", v: Number(num) });
        continue;
      }
      return NaN;
    }
    let p = 0;
    const expr = () => {
      let l = term();
      while (p < toks.length && (toks[p].t === "+" || toks[p].t === "-")) {
        const op = toks[p++].t;
        const r = term();
        l = op === "+" ? l + r : l - r;
      }
      return l;
    };
    const term = () => {
      let l = factor();
      while (p < toks.length && (toks[p].t === "*" || toks[p].t === "/")) {
        const op = toks[p++].t;
        const r = factor();
        l = op === "/" ? (r === 0 ? NaN : l / r) : l * r;
      }
      return l;
    };
    const factor = () => {
      if (p >= toks.length) return NaN;
      if (toks[p].t === "+") { p++; return factor(); }
      if (toks[p].t === "-") { p++; return -factor(); }
      if (toks[p].t === "(") { p++; const v = expr(); if (p < toks.length && toks[p].t === ")") p++; return v; }
      if (toks[p].t === "n") return toks[p++].v;
      return NaN;
    };
    const v = expr();
    return p === toks.length && Number.isFinite(v) ? Math.round(v * 1e9) / 1e9 : NaN;
  }
  function evalAllCells(cells) {
    const cache = new Map(), visiting = new Set();
    const getCell = (k) => {
      if (cache.has(k)) return cache.get(k);
      if (visiting.has(k)) return "#CYCLE!";
      const raw = cells[k];
      if (!raw) { cache.set(k, ""); return ""; }
      if (!String(raw).startsWith("=")) {
        const t = String(raw).trim();
        const n = Number(t);
        const v = t !== "" && Number.isFinite(n) && !/^0[0-9]/.test(t) ? n : raw;
        cache.set(k, v);
        return v;
      }
      visiting.add(k);
      let out;
      try { out = runF(String(raw).slice(1).trim()); } catch { out = "#ERR!"; }
      visiting.delete(k);
      cache.set(k, out);
      return out;
    };
    const rangeNums = (args) => {
      const ns = [];
      for (const a of args) {
        const rm = /^([A-Z]{1,2}[1-9][0-9]{0,2}):([A-Z]{1,2}[1-9][0-9]{0,2})$/i.exec(a.trim());
        if (rm) {
          for (const ref of expandRange(rm[1], rm[2])) {
            const v = getCell(ref);
            if (v !== "") { const n = toNum(v); if (Number.isFinite(n)) ns.push(n); }
          }
        } else {
          const n = toNum(runF(a));
          if (Number.isFinite(n)) ns.push(n);
        }
      }
      return ns;
    };
    const runF = (s) => {
      if (!s) return "";
      if (s.length >= 2 && s.startsWith('"') && s.endsWith('"') && !s.slice(1, -1).includes('"')) return s.slice(1, -1);
      const fm = /^([A-Z]+)\(([\s\S]*)\)$/i.exec(s);
      if (fm) {
        let d = 0, bal = true;
        for (let i = s.indexOf("("); i < s.length; i++) {
          if (s[i] === "(") d++;
          else if (s[i] === ")") { d--; if (d === 0 && i < s.length - 1) { bal = false; break; } }
        }
        if (bal) {
          const fn = fm[1].toUpperCase(), args = splitArgs(fm[2]);
          if (fn === "SUM") return Math.round(rangeNums(args).reduce((a, b) => a + b, 0) * 1e9) / 1e9;
          if (fn === "AVERAGE" || fn === "AVG") { const ns = rangeNums(args); return ns.length ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 1e9) / 1e9 : 0; }
          if (fn === "MIN") { const ns = rangeNums(args); return ns.length ? Math.min(...ns) : 0; }
          if (fn === "MAX") { const ns = rangeNums(args); return ns.length ? Math.max(...ns) : 0; }
          if (fn === "COUNT") return rangeNums(args).length;
          if (fn === "ABS") { const n = toNum(runF(args[0] || "0")); return Number.isFinite(n) ? Math.abs(n) : "#VALUE!"; }
          if (fn === "ROUND") {
            const n = toNum(runF(args[0] || "0"));
            const dp = Math.max(0, Math.min(8, Math.trunc(toNum(runF(args[1] || "0")) || 0)));
            return Number.isFinite(n) ? Math.round(n * Math.pow(10, dp)) / Math.pow(10, dp) : "#VALUE!";
          }
          if (fn === "IF") {
            const cm = /^(.+?)(>=|<=|<>|!=|=|>|<)(.+)$/.exec(args[0] || "");
            let ok = false;
            if (cm) {
              const lv = runF(cm[1].trim()), rv = runF(cm[3].trim());
              const ln = toNum(lv), rn = toNum(rv);
              const numBoth = Number.isFinite(ln) && Number.isFinite(rn) && String(lv) !== "" && String(rv) !== "";
              const a = numBoth ? ln : String(lv), b = numBoth ? rn : String(rv), op = cm[2];
              ok = op === ">=" ? a >= b : op === "<=" ? a <= b : op === ">" ? a > b : op === "<" ? a < b : op === "=" ? a === b : a !== b;
            }
            return runF(ok ? (args[1] ?? "") : (args[2] ?? ""));
          }
        }
      }
      let res = s, g = 0;
      const re = /\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT|ABS|ROUND)\(([^()]*)\)/gi;
      while (re.test(res) && g++ < 16) res = res.replace(re, (full) => String(runF(full)));
      if (/^[A-Z]{1,2}[1-9][0-9]{0,2}$/i.test(res)) return getCell(res.toUpperCase());
      const sub = res.replace(/\b([A-Z]{1,2}[1-9][0-9]{0,2})\b/gi, (m) => {
        const v = getCell(m.toUpperCase());
        const n = toNum(v);
        return Number.isFinite(n) ? String(n) : "0";
      });
      const v = evalArith(sub);
      return Number.isFinite(v) ? v : "#ERR!";
    };
    const out = {};
    for (const k of Object.keys(cells || {})) out[k] = getCell(k);
    return out;
  }

  function renderMdPreview(md) {
    const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let ul = false;
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
    for (const ln of lines) {
      const t = ln.trim();
      if (!t) { if (ul) { out.push("</ul>"); ul = false; } continue; }
      if (t.startsWith("### ")) { if (ul) { out.push("</ul>"); ul = false; } out.push(`<h3>${inline(t.slice(4))}</h3>`); }
      else if (t.startsWith("## ")) { if (ul) { out.push("</ul>"); ul = false; } out.push(`<h2>${inline(t.slice(3))}</h2>`); }
      else if (t.startsWith("# ")) { if (ul) { out.push("</ul>"); ul = false; } out.push(`<h1>${inline(t.slice(2))}</h1>`); }
      else if (t.startsWith("- ") || t.startsWith("* ")) { if (!ul) { out.push("<ul>"); ul = true; } out.push(`<li>${inline(t.slice(2))}</li>`); }
      else { if (ul) { out.push("</ul>"); ul = false; } out.push(`<p>${inline(t)}</p>`); }
    }
    if (ul) out.push("</ul>");
    return out.join("");
  }

  // ── Tabs & Navigation ───────────────────────────────────────────────────────
  function activateTab(target, updateHash = true) {
    const tab = VALID_TABS.has(target) ? target : "notebooks";
    document.querySelectorAll(".one-nav .one-tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll(".one-mob-item[data-tab], .one-mob-pop [data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    document.querySelectorAll(".one-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `panel-${tab}`);
    });
    if (updateHash) {
      const nextHash = tab === "notebooks" ? "" : `#${tab}`;
      const qs = STATE.project ? `?project=${encodeURIComponent(STATE.project)}` : "";
      try { history.replaceState(null, "", `${location.pathname}${qs}${nextHash}`); } catch (_) {}
    }
  }

  function syncTabFromHash() {
    const raw = (location.hash || "").replace(/^#/, "").trim().toLowerCase();
    activateTab(VALID_TABS.has(raw) ? raw : "notebooks", false);
  }

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      if (btn.tagName === "A") ev.preventDefault();
      activateTab(btn.dataset.tab, true);
      document.querySelectorAll("details.one-mob-more[open], details.one-apps-menu[open]").forEach((d) => d.removeAttribute("open"));
    });
  });
  document.addEventListener("click", (ev) => {
    document.querySelectorAll("details.one-mob-more[open], details.one-apps-menu[open]").forEach((d) => {
      if (!d.contains(ev.target)) d.removeAttribute("open");
    });
  });
  window.addEventListener("hashchange", syncTabFromHash);

  // Sync workspace selector to initial ?project=
  const selProj = $("sel-project");
  if (selProj) {
    if (![...selProj.options].some((o) => o.value === STATE.project)) {
      const opt = document.createElement("option");
      opt.value = STATE.project;
      opt.textContent = `s/${STATE.project}`;
      selProj.appendChild(opt);
    }
    selProj.value = STATE.project;
  }

  // ── Master Workspace Loader ─────────────────────────────────────────────────
  async function loadWorkspace() {
    const p = encodeURIComponent(STATE.project);
    const [st, nbs, docs, sheets, slides, dbs, props] = await Promise.all([
      apiJson(`/api/one/status?project=${p}`),
      apiJson(`/api/one/notebooks?project=${p}`),
      apiJson(`/api/one/docs?project=${p}`),
      apiJson(`/api/one/sheets?project=${p}`),
      apiJson(`/api/one/slides?project=${p}`),
      apiJson(`/api/one/databases?project=${p}`),
      apiJson(`/api/one/proposals?project=${p}`)
    ]);

    if (st.ok && st.data && st.data.counts) {
      const c = st.data.counts;
      $("st-counts").textContent = `${c.docs} docs · ${c.sheets} sheets · ${c.slides} decks · ${c.databases} tables · ${c.pending_proposals} proposals`;
      const tools = st.data.mcp_tools || [];
      $("one-tool-count").textContent = String(tools.length);
      $("out-one-tools").innerHTML = tools.map((t) => `<li>${esc(t)}</li>`).join("");
      if (c.blogs && $("blog-suite-pill")) {
        $("blog-suite-pill").textContent = `${c.blogs.engineering} Eng · ${c.blogs.journal} Journal`;
      }
    }

    renderNotebooks((nbs.ok && nbs.data && nbs.data.notebooks) || []);
    STATE.docs = (docs.ok && docs.data && docs.data.docs) || [];
    renderDocs(STATE.docs);
    if (STATE.docs.length && !STATE.docs.some((d) => d.id === STATE.activeDocId)) {
      await openDoc(STATE.docs[0].id);
    }

    STATE.sheets = (sheets.ok && sheets.data && sheets.data.sheets) || [];
    renderSheetsList();
    if (STATE.sheets.length && (!STATE.activeSheet || !STATE.sheets.some((s) => s.id === STATE.activeSheet.id))) {
      await openSheet(STATE.sheets[0].id);
    } else if (!STATE.sheets.length) {
      STATE.activeSheet = null;
      renderSheetGrid();
    }

    STATE.decks = (slides.ok && slides.data && slides.data.decks) || [];
    renderDecksList();
    if (STATE.decks.length && (!STATE.activeDeck || !STATE.decks.some((d) => d.id === STATE.activeDeck.id))) {
      await openDeck(STATE.decks[0].id);
    } else if (!STATE.decks.length) {
      STATE.activeDeck = null;
      renderSlideEditor();
    }

    STATE.databases = (dbs.ok && dbs.data && dbs.data.databases) || [];
    renderDatabases(STATE.databases);
    if (STATE.databases.length && !STATE.databases.some((d) => d.id === STATE.activeDbId)) {
      await openDatabase(STATE.databases[0].id);
    }

    STATE.proposals = (props.ok && props.data && props.data.proposals) || [];
    renderProposals();
  }

  // ── Notebooks & Docs ────────────────────────────────────────────────────────
  function renderNotebooks(list) {
    const el = $("out-notebooks");
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No notebooks in s/${esc(STATE.project)} yet.</div>`;
      return;
    }
    el.innerHTML = list
      .map(
        (n) => `
      <div class="one-item">
        <div class="one-item-title">${esc(n.icon || "📓")} ${esc(n.title)}</div>
        <div class="one-item-meta">${esc(n.description || "Collaborative AitherOne notebook")} · by @${esc(n.owner_id)}</div>
      </div>`
      )
      .join("");
  }

  function renderDocs(list) {
    $("doc-count-label").textContent = `${list.length} doc${list.length === 1 ? "" : "s"}`;
    const el = $("out-docs");
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No documents in s/${esc(STATE.project)} yet. Create one above.</div>`;
      return;
    }
    el.innerHTML = list
      .map(
        (d) => `
      <button type="button" class="one-item clickable${d.id === STATE.activeDocId ? " selected" : ""}" data-doc-id="${esc(d.id)}">
        <div class="one-item-title">${esc(d.icon || "📄")} ${esc(d.title)}</div>
        <div class="one-item-meta"><span class="one-pill">v${esc(d.version || 1)}</span> @${esc(d.updated_by || d.created_by)} · ${esc(d.excerpt || "")}</div>
      </button>`
      )
      .join("");
    el.querySelectorAll("[data-doc-id]").forEach((btn) => {
      btn.addEventListener("click", () => openDoc(btn.dataset.docId));
    });
  }

  async function openDoc(docId) {
    STATE.activeDocId = docId;
    STATE.docPreview = false;
    renderDocs(STATE.docs);
    const res = await apiJson(`/api/one/docs/${encodeURIComponent(docId)}`);
    if (!res.ok || !res.data || !res.data.doc) {
      showToast("Unable to load document.");
      return;
    }
    const d = res.data.doc;
    $("editor-heading").textContent = `${d.icon || "📄"} ${d.title}`;
    $("editor-meta").textContent = `v${d.version || 1} · Updated by @${d.updated_by || d.created_by} · Synced with openAW Docs`;
    $("inp-edit-title").value = d.title || "";
    $("inp-edit-md").value = d.content_md || "";
    $("inp-edit-md").hidden = false;
    $("doc-preview-box").hidden = true;
    $("btn-doc-preview").textContent = "Preview";
    for (const id of ["inp-edit-title", "inp-edit-md", "inp-edit-summary", "btn-doc-save", "inp-comment", "btn-comment", "btn-doc-preview", "btn-doc-print", "btn-promote-blog"]) {
      $(id).disabled = false;
    }
    $("btn-export-md").href = `/api/one/docs/${encodeURIComponent(d.id)}/export/markdown`;
    $("btn-export-md").hidden = false;
    $("btn-export-doc").href = `/api/one/docs/${encodeURIComponent(d.id)}/export/doc`;
    $("btn-export-doc").hidden = false;

    const cmts = res.data.comments || [];
    const revs = res.data.revisions || [];
    const items = [
      ...cmts.map((c) => `<div class="one-item"><div class="one-item-title">@${esc(c.author_login)}</div><div class="one-item-meta">${esc(c.body)}</div></div>`),
      ...revs.slice(0, 6).map((r) => `<div class="one-item"><div class="one-item-meta"><span class="one-pill one-pill-ok">v${esc(r.version)}</span> @${esc(r.edited_by)} · ${esc(r.summary || "Revision")}</div></div>`)
    ];
    $("out-comments").innerHTML = items.length ? items.join("") : `<div class="one-item">No comments yet.</div>`;
  }

  $("btn-doc-preview").addEventListener("click", () => {
    STATE.docPreview = !STATE.docPreview;
    $("inp-edit-md").hidden = STATE.docPreview;
    $("doc-preview-box").hidden = !STATE.docPreview;
    if (STATE.docPreview) $("doc-preview-box").innerHTML = renderMdPreview($("inp-edit-md").value);
    $("btn-doc-preview").textContent = STATE.docPreview ? "Edit Markdown" : "Preview";
  });

  $("btn-doc-print").addEventListener("click", () => {
    const title = $("inp-edit-title").value || "AitherOne Document";
    const win = window.open("", "_blank");
    if (!win) { showToast("Allow pop-ups to print/save PDF."); return; }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Inter,system-ui,sans-serif;max-width:780px;margin:40px auto;color:#111;line-height:1.6}h1{border-bottom:1px solid #ddd;padding-bottom:6px}code{background:#f3f4f6;padding:2px 4px}</style></head><body>${renderMdPreview($("inp-edit-md").value)}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  });

  $("btn-promote-blog").addEventListener("click", async () => {
    if (!STATE.activeDocId) return;
    const track = $("sel-promote-track").value || "engineering";
    const res = await apiJson(`/api/one/docs/${encodeURIComponent(STATE.activeDocId)}/to-blog`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ track, status: "draft", title: $("inp-edit-title").value.trim() })
    });
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to promote docs to Blog Studio.");
      return;
    }
    const b = res.data.blog;
    showToast(`Sent "${b.title}" to Blog Studio (${b.track_label} track). Open /blogs to schedule.`);
    await loadWorkspace();
  });

  // ── Sheets (Excel Replacement) ──────────────────────────────────────────────
  function renderSheetsList() {
    const el = $("out-sheets");
    if (!STATE.sheets.length) {
      el.innerHTML = `<div class="one-item">No spreadsheets in s/${esc(STATE.project)} yet. Create one above.</div>`;
      return;
    }
    el.innerHTML = STATE.sheets
      .map(
        (s) => `
      <button type="button" class="one-item clickable${STATE.activeSheet && STATE.activeSheet.id === s.id ? " selected" : ""}" data-sheet-id="${esc(s.id)}">
        <div class="one-item-title">${esc(s.icon || "▦")} ${esc(s.title)}</div>
        <div class="one-item-meta"><span class="one-pill one-pill-ok">${esc(s.rows)}×${esc(s.cols)}</span> ${esc(s.cell_count || 0)} cells · ${esc(s.description || "")}</div>
      </button>`
      )
      .join("");
    el.querySelectorAll("[data-sheet-id]").forEach((btn) => {
      btn.addEventListener("click", () => openSheet(btn.dataset.sheetId));
    });
  }

  async function openSheet(sheetId) {
    const res = await apiJson(`/api/one/sheets/${encodeURIComponent(sheetId)}`);
    if (!res.ok || !res.data || !res.data.sheet) {
      showToast("Unable to load spreadsheet.");
      return;
    }
    STATE.activeSheet = res.data.sheet;
    STATE.selectedCell = "A1";
    renderSheetsList();
    renderSheetGrid();
  }

  function renderSheetGrid() {
    const sh = STATE.activeSheet;
    const enabled = Boolean(sh);
    for (const id of ["btn-sheet-add-row", "btn-sheet-add-col", "btn-sheet-save", "inp-formula", "btn-formula-apply"]) {
      $(id).disabled = !enabled;
    }
    if (!sh) {
      $("sheet-title-heading").textContent = "Select or Create a Workbook";
      $("sheet-meta").textContent = "Live Excel-style formulas (=SUM, =AVERAGE, =IF, =ROUND) with CSV & .xls export.";
      $("btn-sheet-csv").hidden = true;
      $("btn-sheet-xls").hidden = true;
      $("out-sheet-grid").innerHTML = `<div style="padding:16px" class="one-muted">No active workbook.</div>`;
      return;
    }
    $("sheet-title-heading").textContent = `${sh.icon || "▦"} ${sh.title}`;
    $("sheet-meta").textContent = `${sh.description || "AitherOne Sheets"} · Updated by @${sh.updated_by || sh.owner_id}`;
    $("btn-sheet-csv").href = `/api/one/sheets/${encodeURIComponent(sh.id)}/export/csv`;
    $("btn-sheet-csv").hidden = false;
    $("btn-sheet-xls").href = `/api/one/sheets/${encodeURIComponent(sh.id)}/export/xls`;
    $("btn-sheet-xls").hidden = false;

    const evaluated = evalAllCells(sh.cells || {});
    const cols = Math.max(2, Math.min(26, Number(sh.cols) || 8));
    const rows = Math.max(4, Math.min(100, Number(sh.rows) || 14));

    let html = `<table class="one-sheet-table"><thead><tr><th class="row-hdr">#</th>`;
    for (let c = 0; c < cols; c++) html += `<th>${colLetters(c)}</th>`;
    html += `</tr></thead><tbody>`;
    for (let r = 1; r <= rows; r++) {
      html += `<tr><td class="row-num">${r}</td>`;
      for (let c = 0; c < cols; c++) {
        const ref = `${colLetters(c)}${r}`;
        const raw = (sh.cells && sh.cells[ref]) || "";
        const val = evaluated[ref] ?? "";
        const isFormula = String(raw).startsWith("=");
        const isErr = typeof val === "string" && val.startsWith("#");
        const isNum = typeof val === "number";
        const cls = [
          "sheet-cell",
          isNum ? "is-num" : "",
          isFormula ? "is-formula" : "",
          isErr ? "is-err" : "",
          STATE.selectedCell === ref ? "selected" : ""
        ].filter(Boolean).join(" ");
        html += `<td class="${cls}" data-cell-ref="${ref}" title="${esc(raw || ref)}">${esc(val)}</td>`;
      }
      html += `</tr>`;
    }
    html += `</tbody></table>`;
    $("out-sheet-grid").innerHTML = html;

    $("sheet-cell-ref").textContent = STATE.selectedCell;
    $("inp-formula").value = (sh.cells && sh.cells[STATE.selectedCell]) || "";

    $("out-sheet-grid").querySelectorAll("[data-cell-ref]").forEach((td) => {
      td.addEventListener("click", () => {
        STATE.selectedCell = td.dataset.cellRef;
        renderSheetGrid();
        $("inp-formula").focus();
      });
      td.addEventListener("dblclick", () => {
        STATE.selectedCell = td.dataset.cellRef;
        $("inp-formula").focus();
        $("inp-formula").select();
      });
    });
  }

  function applyFormulaCell() {
    if (!STATE.activeSheet) return;
    const ref = STATE.selectedCell;
    const val = $("inp-formula").value;
    STATE.activeSheet.cells = STATE.activeSheet.cells || {};
    if (val === "") delete STATE.activeSheet.cells[ref];
    else STATE.activeSheet.cells[ref] = val;
    renderSheetGrid();
  }

  $("btn-formula-apply").addEventListener("click", applyFormulaCell);
  $("inp-formula").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyFormulaCell();
    }
  });
  $("btn-sheet-add-row").addEventListener("click", () => {
    if (!STATE.activeSheet) return;
    STATE.activeSheet.rows = Math.min(100, Number(STATE.activeSheet.rows || 14) + 4);
    renderSheetGrid();
  });
  $("btn-sheet-add-col").addEventListener("click", () => {
    if (!STATE.activeSheet) return;
    STATE.activeSheet.cols = Math.min(26, Number(STATE.activeSheet.cols || 7) + 2);
    renderSheetGrid();
  });
  $("inp-sheet-csv").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !STATE.activeSheet) return;
    const text = await file.text();
    const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.length > 0);
    const nextCells = {};
    let maxCols = STATE.activeSheet.cols || 7;
    lines.slice(0, 60).forEach((ln, rIdx) => {
      const cols = ln.includes("\t") ? ln.split("\t") : ln.split(",");
      maxCols = Math.max(maxCols, Math.min(26, cols.length));
      cols.slice(0, 26).forEach((raw, cIdx) => {
        const clean = raw.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"');
        if (clean !== "") nextCells[`${colLetters(cIdx)}${rIdx + 1}`] = clean;
      });
    });
    STATE.activeSheet.cells = nextCells;
    STATE.activeSheet.rows = Math.max(STATE.activeSheet.rows || 14, Math.min(100, lines.length + 2));
    STATE.activeSheet.cols = maxCols;
    renderSheetGrid();
    showToast(`Imported ${lines.length} CSV rows into "${STATE.activeSheet.title}". Click Save Sheet to persist.`);
    e.target.value = "";
  });
  $("btn-sheet-save").addEventListener("click", async () => {
    if (!STATE.activeSheet) return;
    const sh = STATE.activeSheet;
    const res = await apiJson(`/api/one/sheets/${encodeURIComponent(sh.id)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: sh.title, description: sh.description, rows: sh.rows, cols: sh.cols, cells: sh.cells || {} })
    });
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to save spreadsheets.");
      return;
    }
    STATE.activeSheet = res.data.sheet;
    renderSheetGrid();
    showToast(`Saved workbook "${sh.title}".`);
  });

  // ── Slides (PowerPoint Replacement) ─────────────────────────────────────────
  function renderDecksList() {
    const el = $("out-decks");
    if (!STATE.decks.length) {
      el.innerHTML = `<div class="one-item">No slide decks in s/${esc(STATE.project)} yet.</div>`;
      return;
    }
    el.innerHTML = STATE.decks
      .map(
        (d) => `
      <button type="button" class="one-item clickable${STATE.activeDeck && STATE.activeDeck.id === d.id ? " selected" : ""}" data-deck-id="${esc(d.id)}">
        <div class="one-item-title">▤ ${esc(d.title)}</div>
        <div class="one-item-meta"><span class="one-pill one-pill-ok">${esc(d.slide_count || 0)} slides</span> ${esc(d.theme || "obsidian")}</div>
      </button>`
      )
      .join("");
    el.querySelectorAll("[data-deck-id]").forEach((btn) => {
      btn.addEventListener("click", () => openDeck(btn.dataset.deckId));
    });
  }

  async function openDeck(deckId) {
    const res = await apiJson(`/api/one/slides/${encodeURIComponent(deckId)}`);
    if (!res.ok || !res.data || !res.data.deck) {
      showToast("Unable to load presentation.");
      return;
    }
    STATE.activeDeck = res.data.deck;
    STATE.activeSlideIdx = 0;
    renderDecksList();
    renderSlideEditor();
  }

  function renderSlideMarkup(deck, slide, idx) {
    const bullets = Array.isArray(slide.bullets) ? slide.bullets : [];
    const listCls = slide.layout === "two-col" ? "one-slide-bullets two-col" : slide.layout === "metric" ? "one-slide-bullets metric" : "one-slide-bullets";
    return `
      <div class="one-slide-kicker">${esc(deck.title)} · Slide ${idx + 1} / ${deck.slides.length}</div>
      <div class="one-slide-title">${esc(slide.title || `Slide ${idx + 1}`)}</div>
      ${slide.subtitle ? `<div class="one-slide-sub">${esc(slide.subtitle)}</div>` : ""}
      ${bullets.length ? `<ul class="${listCls}">${bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
    `;
  }

  function renderSlideEditor() {
    const deck = STATE.activeDeck;
    const enabled = Boolean(deck);
    for (const id of ["btn-slide-add", "sel-deck-theme", "btn-slide-present", "btn-deck-save", "inp-slide-title", "sel-slide-layout", "inp-slide-sub", "inp-slide-bullets", "inp-slide-notes", "btn-slide-dup", "btn-slide-del"]) {
      $(id).disabled = !enabled;
    }
    if (!deck) {
      $("deck-heading").textContent = "Select or Create a Presentation";
      $("btn-deck-export").hidden = true;
      $("out-slide-thumbs").innerHTML = "";
      $("slide-stage").innerHTML = `<div class="one-muted">No active presentation deck.</div>`;
      return;
    }
    if (!Array.isArray(deck.slides) || !deck.slides.length) {
      deck.slides = [{ id: "s1", layout: "title", title: deck.title, subtitle: "", bullets: [], notes: "" }];
    }
    STATE.activeSlideIdx = Math.max(0, Math.min(deck.slides.length - 1, STATE.activeSlideIdx));
    const slide = deck.slides[STATE.activeSlideIdx];

    $("deck-heading").textContent = `▤ ${deck.title}`;
    $("deck-meta").textContent = `${deck.slides.length} slides · Theme: ${deck.theme} · Updated by @${deck.updated_by || deck.owner_id}`;
    $("sel-deck-theme").value = deck.theme || "obsidian";
    $("btn-deck-export").href = `/api/one/slides/${encodeURIComponent(deck.id)}/export/html`;
    $("btn-deck-export").hidden = false;

    $("out-slide-thumbs").innerHTML = deck.slides
      .map(
        (s, i) => `
      <button type="button" class="one-item clickable${i === STATE.activeSlideIdx ? " selected" : ""}" data-slide-idx="${i}">
        <div class="one-item-title"><span class="one-pill">${i + 1}</span> ${esc(s.title || "Untitled")}</div>
        <div class="one-item-meta">${esc(s.layout || "bullets")} · ${(s.bullets || []).length} points</div>
      </button>`
      )
      .join("");
    $("out-slide-thumbs").querySelectorAll("[data-slide-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        STATE.activeSlideIdx = Number(btn.dataset.slideIdx);
        renderSlideEditor();
      });
    });

    const stage = $("slide-stage");
    stage.className = `one-slide-stage theme-${deck.theme || "obsidian"}`;
    stage.innerHTML = renderSlideMarkup(deck, slide, STATE.activeSlideIdx);

    $("inp-slide-title").value = slide.title || "";
    $("sel-slide-layout").value = slide.layout || "bullets";
    $("inp-slide-sub").value = slide.subtitle || "";
    $("inp-slide-bullets").value = (slide.bullets || []).join("\n");
    $("inp-slide-notes").value = slide.notes || "";
  }

  function syncActiveSlideInputs() {
    if (!STATE.activeDeck) return;
    const s = STATE.activeDeck.slides[STATE.activeSlideIdx];
    if (!s) return;
    s.title = $("inp-slide-title").value;
    s.layout = $("sel-slide-layout").value;
    s.subtitle = $("inp-slide-sub").value;
    s.bullets = $("inp-slide-bullets").value.split("\n").map((x) => x.trim()).filter(Boolean);
    s.notes = $("inp-slide-notes").value;
    $("slide-stage").innerHTML = renderSlideMarkup(STATE.activeDeck, s, STATE.activeSlideIdx);
  }
  for (const id of ["inp-slide-title", "sel-slide-layout", "inp-slide-sub", "inp-slide-bullets", "inp-slide-notes"]) {
    $(id).addEventListener("input", syncActiveSlideInputs);
  }
  $("sel-deck-theme").addEventListener("change", () => {
    if (!STATE.activeDeck) return;
    STATE.activeDeck.theme = $("sel-deck-theme").value;
    renderSlideEditor();
  });
  $("btn-slide-add").addEventListener("click", () => {
    if (!STATE.activeDeck) return;
    STATE.activeDeck.slides.push({
      id: `s${Date.now()}`,
      layout: "bullets",
      title: `Slide ${STATE.activeDeck.slides.length + 1}`,
      subtitle: "",
      bullets: ["Key takeaway 1", "Key takeaway 2"],
      notes: ""
    });
    STATE.activeSlideIdx = STATE.activeDeck.slides.length - 1;
    renderSlideEditor();
  });
  $("btn-slide-dup").addEventListener("click", () => {
    if (!STATE.activeDeck) return;
    const cur = STATE.activeDeck.slides[STATE.activeSlideIdx];
    const copy = JSON.parse(JSON.stringify(cur));
    copy.id = `s${Date.now()}`;
    STATE.activeDeck.slides.splice(STATE.activeSlideIdx + 1, 0, copy);
    STATE.activeSlideIdx += 1;
    renderSlideEditor();
  });
  $("btn-slide-del").addEventListener("click", () => {
    if (!STATE.activeDeck || STATE.activeDeck.slides.length <= 1) return;
    STATE.activeDeck.slides.splice(STATE.activeSlideIdx, 1);
    STATE.activeSlideIdx = Math.max(0, STATE.activeSlideIdx - 1);
    renderSlideEditor();
  });
  $("btn-deck-save").addEventListener("click", async () => {
    if (!STATE.activeDeck) return;
    syncActiveSlideInputs();
    const d = STATE.activeDeck;
    const res = await apiJson(`/api/one/slides/${encodeURIComponent(d.id)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: d.title, description: d.description, theme: d.theme, slides: d.slides })
    });
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to save decks.");
      return;
    }
    STATE.activeDeck = res.data.deck;
    renderSlideEditor();
    showToast(`Saved presentation "${d.title}".`);
  });

  // Presenter Mode
  function renderPresenter() {
    const deck = STATE.activeDeck;
    if (!deck || !STATE.presenterOpen) return;
    const slide = deck.slides[STATE.activeSlideIdx] || deck.slides[0];
    $("presenter-counter").textContent = `${deck.title} · Slide ${STATE.activeSlideIdx + 1} / ${deck.slides.length}`;
    $("presenter-stage").innerHTML = renderSlideMarkup(deck, slide, STATE.activeSlideIdx);
    $("presenter-notes").textContent = slide.notes ? `Speaker Notes: ${slide.notes}` : "Speaker Notes: — (Use ← / → or Space to navigate, Esc to exit)";
  }
  $("btn-slide-present").addEventListener("click", () => {
    if (!STATE.activeDeck) return;
    STATE.presenterOpen = true;
    $("presenter-overlay").hidden = false;
    renderPresenter();
  });
  $("btn-pres-close").addEventListener("click", () => {
    STATE.presenterOpen = false;
    $("presenter-overlay").hidden = true;
  });
  $("btn-pres-prev").addEventListener("click", () => {
    if (!STATE.activeDeck) return;
    STATE.activeSlideIdx = Math.max(0, STATE.activeSlideIdx - 1);
    renderPresenter();
    renderSlideEditor();
  });
  $("btn-pres-next").addEventListener("click", () => {
    if (!STATE.activeDeck) return;
    STATE.activeSlideIdx = Math.min(STATE.activeDeck.slides.length - 1, STATE.activeSlideIdx + 1);
    renderPresenter();
    renderSlideEditor();
  });
  window.addEventListener("keydown", (e) => {
    if (!STATE.presenterOpen || !STATE.activeDeck) return;
    if (e.key === "Escape") { STATE.presenterOpen = false; $("presenter-overlay").hidden = true; }
    else if (e.key === "ArrowRight" || e.key === " ") {
      e.preventDefault();
      STATE.activeSlideIdx = Math.min(STATE.activeDeck.slides.length - 1, STATE.activeSlideIdx + 1);
      renderPresenter();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      STATE.activeSlideIdx = Math.max(0, STATE.activeSlideIdx - 1);
      renderPresenter();
    }
  });

  // ── Structured Databases ────────────────────────────────────────────────────
  function renderDatabases(list) {
    const el = $("out-databases");
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No tables in s/${esc(STATE.project)} yet. Create one above.</div>`;
      return;
    }
    el.innerHTML = list
      .map(
        (d) => `
      <button type="button" class="one-item clickable${d.id === STATE.activeDbId ? " selected" : ""}" data-db-id="${esc(d.id)}">
        <div class="one-item-title">${esc(d.icon || "📊")} ${esc(d.name)}</div>
        <div class="one-item-meta"><span class="one-pill one-pill-ok">${esc(d.row_count || 0)} rows</span> ${esc(d.description || "")}</div>
      </button>`
      )
      .join("");
    el.querySelectorAll("[data-db-id]").forEach((btn) => {
      btn.addEventListener("click", () => openDatabase(btn.dataset.dbId));
    });
  }

  async function openDatabase(dbId) {
    STATE.activeDbId = dbId;
    renderDatabases(STATE.databases);
    const res = await apiJson(`/api/one/databases/${encodeURIComponent(dbId)}/rows`);
    if (!res.ok || !res.data || !res.data.database) return;
    const db = res.data.database;
    const rows = res.data.rows || [];
    const cols = db.columns || [];
    STATE.activeDbCols = cols;
    $("db-table-title").textContent = `${db.icon || "📊"} ${db.name}`;
    $("db-table-desc").textContent = db.description || "Structured AitherOne table";
    $("db-row-badge").textContent = `${rows.length} row${rows.length === 1 ? "" : "s"}`;
    $("btn-db-csv").href = `/api/one/databases/${encodeURIComponent(db.id)}/export/csv`;
    $("btn-db-csv").hidden = false;

    const thead = `<tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr>`;
    const tbody = rows.length
      ? rows.map((r) => `<tr>${cols.map((c) => `<td>${esc((r.cells && r.cells[c.key]) || "")}</td>`).join("")}</tr>`).join("")
      : `<tr><td colspan="${Math.max(1, cols.length)}">No rows yet.</td></tr>`;
    $("out-db-table").innerHTML = `<table class="one-table"><thead>${thead}</thead><tbody>${tbody}</tbody></table>`;

    $("row-fields").innerHTML = cols
      .map((c) => `<input type="text" data-col-key="${esc(c.key)}" placeholder="${esc(c.label)}">`)
      .join("");
    $("btn-row-add").disabled = false;
  }

  // ── Agent Proposals ─────────────────────────────────────────────────────────
  function renderProposals() {
    const el = $("out-proposals");
    const list = STATE.propFilter
      ? STATE.proposals.filter((p) => String(p.proposer || "").toLowerCase() === STATE.propFilter)
      : STATE.proposals;
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No agent proposals matching filter in s/${esc(STATE.project)}. Agents submit edits via MCP tool <code>one_propose_doc_edit</code>.</div>`;
      return;
    }
    el.innerHTML = list
      .map((p) => {
        const cls = p.status === "accepted" ? "one-pill-ok" : p.status === "rejected" ? "one-pill-bad" : "one-pill-warn";
        const actions =
          p.status === "pending"
            ? `<div class="one-btn-group" style="margin-top:8px">
                <button type="button" class="one-btn-ok" data-prop-act="accept" data-doc-id="${esc(p.doc_id)}" data-prop-id="${esc(p.id)}">Accept &amp; Write Revision</button>
                <button type="button" class="one-btn-bad" data-prop-act="reject" data-doc-id="${esc(p.doc_id)}" data-prop-id="${esc(p.id)}">Reject</button>
               </div>`
            : `<div class="one-item-meta" style="margin-top:6px">Reviewed by @${esc(p.reviewer || "member")}</div>`;
        return `
          <div class="one-item">
            <div class="one-item-title"><span class="one-pill ${cls}">${esc(p.status)}</span> ${esc(p.summary)}</div>
            <div class="one-item-meta">Doc: ${esc(p.doc_title || p.doc_id)} · Proposed by @${esc(p.proposer)}</div>
            <pre class="one-pre" style="margin-top:8px">${esc(String(p.proposed_md || "").slice(0, 600))}</pre>
            ${actions}
          </div>`;
      })
      .join("");

    el.querySelectorAll("[data-prop-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.propAct;
        const docId = btn.dataset.docId;
        const propId = btn.dataset.propId;
        const res = await apiJson(`/api/one/docs/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(propId)}/${act}`, { method: "POST" });
        if (!res.ok) {
          showToast((res.data && res.data.error && res.data.error.message) || "Sign in to openAW to review proposals.");
          return;
        }
        showToast(act === "accept" ? `Proposal accepted (saved as v${res.data.new_version}).` : "Proposal rejected.");
        await loadWorkspace();
      });
    });
  }

  document.querySelectorAll("[data-prop-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      STATE.propFilter = btn.dataset.propFilter || "";
      document.querySelectorAll("[data-prop-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      renderProposals();
    });
  });

  // ── Forms & Event Wiring ────────────────────────────────────────────────────
  $("sel-project").addEventListener("change", async (e) => {
    STATE.project = e.target.value || "aitherium";
    STATE.activeDocId = null;
    STATE.activeSheet = null;
    STATE.activeDeck = null;
    STATE.activeDbId = null;
    try { history.replaceState(null, "", `${location.pathname}?project=${encodeURIComponent(STATE.project)}${location.hash}`); } catch (_) {}
    await loadWorkspace();
  });

  $("form-nb").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await apiJson("/api/one/notebooks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: STATE.project, title: $("inp-nb-title").value.trim(), description: $("inp-nb-desc").value.trim() })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create notebooks."); return; }
    $("inp-nb-title").value = "";
    $("inp-nb-desc").value = "";
    showToast("Notebook created.");
    await loadWorkspace();
  });

  $("form-doc-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("inp-doc-title").value.trim();
    const res = await apiJson("/api/one/docs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: STATE.project, title, content_md: `# ${title}\n\n` })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create documents."); return; }
    $("inp-doc-title").value = "";
    STATE.activeDocId = res.data.doc.id;
    showToast("Document created.");
    await loadWorkspace();
  });

  $("form-doc-save").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!STATE.activeDocId) return;
    const res = await apiJson(`/api/one/docs/${encodeURIComponent(STATE.activeDocId)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: $("inp-edit-title").value.trim(),
        content_md: $("inp-edit-md").value,
        summary: $("inp-edit-summary").value.trim() || "Edited in AitherOne"
      })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to save revisions."); return; }
    $("inp-edit-summary").value = "";
    showToast(`Saved revision v${res.data.doc.version}.`);
    await loadWorkspace();
  });

  $("form-comment").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!STATE.activeDocId) return;
    const body = $("inp-comment").value.trim();
    if (!body) return;
    const res = await apiJson(`/api/one/docs/${encodeURIComponent(STATE.activeDocId)}/comments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to comment."); return; }
    $("inp-comment").value = "";
    await openDoc(STATE.activeDocId);
  });

  $("form-sheet-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await apiJson("/api/one/sheets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        project: STATE.project,
        title: $("inp-sheet-title").value.trim(),
        description: $("inp-sheet-desc").value.trim(),
        cells: { A1: "Item", B1: "Value", C1: "Notes", A2: "Sample", B2: "100", A4: "Total", B4: "=SUM(B2:B3)" }
      })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create workbooks."); return; }
    $("inp-sheet-title").value = "";
    $("inp-sheet-desc").value = "";
    STATE.activeSheet = res.data.sheet;
    showToast("Workbook created.");
    await loadWorkspace();
  });

  $("form-deck-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await apiJson("/api/one/slides", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        project: STATE.project,
        title: $("inp-deck-title").value.trim(),
        theme: $("sel-deck-theme-new").value || "obsidian"
      })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create presentations."); return; }
    $("inp-deck-title").value = "";
    STATE.activeDeck = res.data.deck;
    showToast("Presentation deck created.");
    await loadWorkspace();
  });

  $("form-db-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("inp-db-name").value.trim();
    const rawCols = $("inp-db-cols").value.trim();
    const columns = rawCols
      ? rawCols.split(",").map((s) => s.trim()).filter(Boolean).map((label) => ({ key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"), label, type: "text" }))
      : undefined;
    const res = await apiJson("/api/one/databases", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: STATE.project, name, columns })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create tables."); return; }
    $("inp-db-name").value = "";
    $("inp-db-cols").value = "";
    STATE.activeDbId = res.data.database.id;
    showToast("Table created.");
    await loadWorkspace();
  });

  $("form-row-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!STATE.activeDbId) return;
    const cells = {};
    $("row-fields").querySelectorAll("[data-col-key]").forEach((inp) => { cells[inp.dataset.colKey] = inp.value.trim(); });
    const res = await apiJson(`/api/one/databases/${encodeURIComponent(STATE.activeDbId)}/rows`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cells })
    });
    if (!res.ok) { showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to add rows."); return; }
    $("row-fields").querySelectorAll("[data-col-key]").forEach((inp) => { inp.value = ""; });
    showToast("Row added.");
    await openDatabase(STATE.activeDbId);
  });

  function syncDesktopDetails(selector, query = "(min-width: 761px)") {
    const el = document.querySelector(selector);
    if (!el || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const apply = () => { if (mq.matches) el.setAttribute("open", ""); else el.removeAttribute("open"); };
    apply();
    if (typeof mq.addEventListener === "function") mq.addEventListener("change", apply);
    else if (typeof mq.addListener === "function") mq.addListener(apply);
  }

  syncDesktopDetails(".one-info-wrap", "(min-width: 761px)");
  syncTabFromHash();
  loadWorkspace();
})();
