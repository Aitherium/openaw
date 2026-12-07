(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const VALID_TABS = new Set(["notebooks", "databases", "proposals", "graph"]);
  const STATE = {
    project: "openaw",
    docs: [],
    activeDocId: null,
    databases: [],
    activeDbId: null,
    activeDbCols: []
  };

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
    } catch (_) {
      return fallback;
    }
  }

  function showToast(msg) {
    const el = $("one-toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 4200);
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

  function activateTab(target, updateHash = true) {
    const tab = VALID_TABS.has(target) ? target : "notebooks";
    document.querySelectorAll(".one-tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      if (on && typeof b.scrollIntoView === "function") {
        try { b.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); } catch (_) {}
      }
    });
    document.querySelectorAll(".one-mob-item[data-tab], .one-mob-pop [data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    const more = document.querySelector(".one-mob-more");
    if (more) {
      const sum = more.querySelector("summary");
      if (sum) sum.classList.toggle("active", tab === "graph");
    }
    document.querySelectorAll(".one-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `panel-${tab}`);
    });
    if (updateHash) {
      const nextHash = tab === "notebooks" ? "" : `#${tab}`;
      if (location.hash !== nextHash) {
        try { history.replaceState(null, "", nextHash || location.pathname); } catch (_) {}
      }
    }
  }

  function syncTabFromHash() {
    const raw = (location.hash || "").replace(/^#/, "").trim().toLowerCase();
    activateTab(VALID_TABS.has(raw) ? raw : "notebooks", false);
  }

  document.querySelectorAll(".one-tab, [data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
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

  async function loadWorkspace() {
    const p = encodeURIComponent(STATE.project);
    const [st, nbs, docs, dbs, props] = await Promise.all([
      apiJson(`/api/one/status?project=${p}`),
      apiJson(`/api/one/notebooks?project=${p}`),
      apiJson(`/api/one/docs?project=${p}`),
      apiJson(`/api/one/databases?project=${p}`),
      apiJson(`/api/one/proposals?project=${p}`)
    ]);

    if (st.ok && st.data && st.data.counts) {
      const c = st.data.counts;
      $("st-counts").textContent = `${c.notebooks} notebooks · ${c.docs} docs · ${c.databases} tables · ${c.pending_proposals} proposals`;
      const tools = st.data.mcp_tools || [];
      $("out-one-tools").innerHTML = tools.map((t) => `<li>${esc(t)}</li>`).join("");
    }

    renderNotebooks((nbs.ok && nbs.data && nbs.data.notebooks) || []);
    STATE.docs = (docs.ok && docs.data && docs.data.docs) || [];
    renderDocs(STATE.docs);
    if (STATE.docs.length && !STATE.docs.some((d) => d.id === STATE.activeDocId)) {
      await openDoc(STATE.docs[0].id);
    }

    STATE.databases = (dbs.ok && dbs.data && dbs.data.databases) || [];
    renderDatabases(STATE.databases);
    if (STATE.databases.length && !STATE.databases.some((d) => d.id === STATE.activeDbId)) {
      await openDatabase(STATE.databases[0].id);
    }

    renderProposals((props.ok && props.data && props.data.proposals) || []);
  }

  function renderNotebooks(list) {
    const el = $("out-notebooks");
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No notebooks in this workspace yet.</div>`;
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
      el.innerHTML = `<div class="one-item">No workspace documents yet. Create one above.</div>`;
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
    renderDocs(STATE.docs);
    const res = await apiJson(`/api/one/docs/${encodeURIComponent(docId)}`);
    if (!res.ok || !res.data || !res.data.doc) {
      showToast("Unable to load document.");
      return;
    }
    const d = res.data.doc;
    $("editor-heading").textContent = `${d.icon || "📄"} ${d.title}`;
    $("editor-meta").textContent = `v${d.version || 1} · Updated by @${d.updated_by || d.created_by} · Synced with openAW Workspace Docs`;
    $("inp-edit-title").value = d.title || "";
    $("inp-edit-md").value = d.content_md || "";
    $("inp-edit-title").disabled = false;
    $("inp-edit-md").disabled = false;
    $("inp-edit-summary").disabled = false;
    $("btn-doc-save").disabled = false;
    $("inp-comment").disabled = false;
    $("btn-comment").disabled = false;
    const exp = $("btn-export-md");
    exp.href = `/api/one/docs/${encodeURIComponent(d.id)}/export/markdown`;
    exp.hidden = false;

    const cmts = res.data.comments || [];
    const revs = res.data.revisions || [];
    const out = $("out-comments");
    const items = [
      ...cmts.map((c) => `<div class="one-item"><div class="one-item-title">@${esc(c.author_login)}</div><div class="one-item-meta">${esc(c.body)}</div></div>`),
      ...revs.slice(0, 5).map((r) => `<div class="one-item"><div class="one-item-meta"><span class="one-pill one-pill-ok">v${esc(r.version)}</span> @${esc(r.edited_by)} · ${esc(r.summary || "Revision")}</div></div>`)
    ];
    out.innerHTML = items.length ? items.join("") : `<div class="one-item">No comments yet.</div>`;
  }

  function renderDatabases(list) {
    const el = $("out-databases");
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No databases yet. Create one above.</div>`;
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
    $("db-table-desc").textContent = db.description || "Structured AitherOne database";
    $("db-row-badge").textContent = `${rows.length} row${rows.length === 1 ? "" : "s"}`;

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

  function renderProposals(list) {
    const el = $("out-proposals");
    if (!list.length) {
      el.innerHTML = `<div class="one-item">No agent proposals in this workspace. Agents can submit edits via MCP tool <code>one_propose_doc_edit</code>.</div>`;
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

  $("sel-project").addEventListener("change", async (e) => {
    STATE.project = e.target.value || "openaw";
    STATE.activeDocId = null;
    STATE.activeDbId = null;
    await loadWorkspace();
  });

  $("form-nb").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("inp-nb-title").value.trim();
    const description = $("inp-nb-desc").value.trim();
    const res = await apiJson("/api/one/notebooks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: STATE.project, title, description })
    });
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create notebooks (free for openAW members).");
      return;
    }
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
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create documents.");
      return;
    }
    $("inp-doc-title").value = "";
    STATE.activeDocId = res.data.doc.id;
    showToast("Document created and synced with openAW Docs.");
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
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to save revisions.");
      return;
    }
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
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to comment.");
      return;
    }
    $("inp-comment").value = "";
    await openDoc(STATE.activeDocId);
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
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to create databases.");
      return;
    }
    $("inp-db-name").value = "";
    $("inp-db-cols").value = "";
    STATE.activeDbId = res.data.database.id;
    showToast("Database created.");
    await loadWorkspace();
  });

  $("form-row-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!STATE.activeDbId) return;
    const cells = {};
    $("row-fields").querySelectorAll("[data-col-key]").forEach((inp) => {
      cells[inp.dataset.colKey] = inp.value.trim();
    });
    const res = await apiJson(`/api/one/databases/${encodeURIComponent(STATE.activeDbId)}/rows`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cells })
    });
    if (!res.ok) {
      showToast((res.data && res.data.error && res.data.error.message) || "Sign in on openAW to add rows.");
      return;
    }
    $("row-fields").querySelectorAll("[data-col-key]").forEach((inp) => { inp.value = ""; });
    showToast("Row added.");
    await openDatabase(STATE.activeDbId);
  });

  syncTabFromHash();
  loadWorkspace();
})();
