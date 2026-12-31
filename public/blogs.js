(function () {
  "use strict";

  const params0 = new URLSearchParams(location.search || "");
  const state = {
    site: (params0.get("site") || "aitherium").toLowerCase().replace(/[^a-z0-9-]+/g, "") || "aitherium",
    sites: [],
    siteObj: null,
    track: "",
    status: "",
    q: "",
    canManage: false,
    canCreateSite: false,
    posts: [],
    selectedSlug: null,
    isNew: false,
    modalMode: "create"
  };

  const $ = (id) => document.getElementById(id);

  function showBanner(msg, kind = "") {
    const el = $("blBanner");
    if (!el) return;
    if (!msg) { el.hidden = true; return; }
    el.textContent = msg;
    el.className = "bl-banner" + (kind ? " is-" + kind : "");
    el.hidden = false;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      credentials: "same-origin",
      headers: { "content-type": "application/json", ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = (data && data.error && data.error.message) || data.message || data.error || `HTTP ${res.status}`;
      throw new Error(typeof errMsg === "string" ? errMsg : `HTTP ${res.status}`);
    }
    return data;
  }

  async function loadSites() {
    try {
      const data = await api("/api/blogs/sites", { headers: {} });
      state.sites = Array.isArray(data.sites) ? data.sites : [];
      state.canCreateSite = Boolean(data.can_create_site);
      const sel = $("blSiteSelect");
      if (sel && state.sites.length) {
        sel.innerHTML = state.sites.map((s) =>
          `<option value="${esc(s.slug)}">${esc(s.name)} (${esc(s.slug)})${s.can_manage ? " ★" : ""}</option>`
        ).join("");
        if (state.sites.some((s) => s.slug === state.site)) sel.value = state.site;
        else {
          state.site = state.sites[0].slug;
          sel.value = state.site;
        }
      }
      $("blCreateSiteBtn").hidden = !state.canCreateSite;
    } catch {
      // keep default aitherium
    }
  }

  function applySiteHeader(site, feeds) {
    if (!site) return;
    state.siteObj = site;
    const engLbl = site.eng_label || "Engineering";
    const jrnLbl = site.journal_label || "Journal";
    $("blModeBadge").textContent =
      site.hosting_mode === "openaw_hosted"
        ? "Hosted Free on openAW"
        : site.hosting_mode === "external_website"
          ? "External Website CMS"
          : "Hybrid · Web + openAW";
    $("mEngLabel").textContent = `${engLbl} Track`;
    $("mJrnLabel").textContent = `${jrnLbl} Track`;
    $("tEngLbl").textContent = engLbl;
    $("tJrnLbl").textContent = jrnLbl;
    $("fTrack").options[0].textContent = engLbl;
    $("fTrack").options[1].textContent = `${jrnLbl}${site.substack_track === "journal" ? " (Substack)" : ""}`;

    const hosted = (feeds && feeds.hosted_blog) || `/b/${encodeURIComponent(site.slug)}`;
    $("lnkHosted").href = hosted;
    $("lnkHosted").textContent = `/b/${site.slug} ↗`;

    if (site.website_url) {
      $("lnkWebsite").href = site.website_url;
      $("lnkWebsite").textContent = site.website_url.replace(/^https?:\/\//, "").replace(/\/+$/, "") + " ↗";
      $("lnkWebsite").hidden = false;
    } else {
      $("lnkWebsite").hidden = true;
    }

    if (site.substack_url) {
      $("lnkSubstack").href = site.substack_url;
      $("lnkSubstack").hidden = false;
    } else {
      $("lnkSubstack").hidden = true;
    }

    if (feeds) {
      $("lnkEngRss").href = feeds.openaw_engineering;
      $("lnkJrnRss").href = feeds.openaw_journal;
      $("lnkJsonFeed").href = feeds.json_feed;
      $("feedHostedUrl").textContent = feeds.hosted_blog;
      $("feedSubstackRss").textContent = feeds.substack_import_rss || "Disabled (substack_track=none)";
      $("feedEngUrl").textContent = feeds.openaw_engineering;
      $("feedJsonUrl").textContent = feeds.json_feed;
      $("embedSnippet").textContent =
        `const feed = await fetch("${feeds.json_feed}").then(r => r.json());\n` +
        `// Or filter by track: ${feeds.json_feed}?track=engineering\n` +
        `// Substack Import RSS: ${feeds.substack_import_rss || feeds.openaw_journal}`;
    }

    $("emptySiteTitle").textContent = `${site.name} — Dual-Blog Control Plane`;
    $("emptySiteDesc").textContent = site.description || "Select a post to inspect or edit, or configure your Substack & custom website links.";
  }

  async function loadPosts() {
    const params = new URLSearchParams();
    params.set("site", state.site);
    if (state.track) params.set("track", state.track);
    if (state.status) params.set("status", state.status);
    if (state.q.trim()) params.set("q", state.q.trim());
    params.set("limit", "200");

    try {
      const data = await api("/api/blogs?" + params.toString(), { headers: {} });
      state.canManage = Boolean(data.can_manage);
      state.canCreateSite = Boolean(data.can_create_site);
      state.posts = Array.isArray(data.posts) ? data.posts : [];

      applySiteHeader(data.site, data.feeds);

      const c = data.counts || {};
      $("mEng").textContent = String(c.engineering || 0);
      $("mJournal").textContent = String(c.journal || 0);
      $("mSubstack").textContent = `${c.substack_synced || 0} / ${(c.substack_synced || 0) + (c.substack_pending || 0)}`;
      $("mSubstackSub").textContent = `${c.substack_synced || 0} confirmed on Substack · ${c.substack_pending || 0} queued`;
      $("mQueue").textContent = String((c.draft || 0) + (c.scheduled || 0));
      $("mSyncSub").textContent = data.last_sync
        ? `Drafts ${c.draft || 0} · Sched ${c.scheduled || 0} · Synced ${String(data.last_sync.ran_at || "").slice(0, 16).replace("T", " ")}Z`
        : `Drafts ${c.draft || 0} · Sched ${c.scheduled || 0}`;
      if ($("mSubscribers")) $("mSubscribers").textContent = String(c.subscribers || 0);

      $("tAll").textContent = String(c.all || 0);
      $("tEng").textContent = String(c.engineering || 0);
      $("tJrn").textContent = String(c.journal || 0);

      const authBadge = $("blAuthBadge");
      $("blCreateSiteBtn").hidden = !state.canCreateSite;
      if (state.canManage) {
        authBadge.textContent = `Owner: ${data.viewer ? data.viewer.login : "signed in"}`;
        authBadge.className = "bl-auth-badge bl-emerald";
        $("blConfigSiteBtn").hidden = false;
        $("blSyncBtn").hidden = false;
        $("blNewBtn").hidden = false;
      } else if (data.viewer) {
        authBadge.textContent = `Signed in (${data.viewer.login}) — create your own blog →`;
        authBadge.className = "bl-auth-badge";
        $("blConfigSiteBtn").hidden = true;
        $("blSyncBtn").hidden = true;
        $("blNewBtn").hidden = true;
      } else {
        authBadge.innerHTML = `<a href="/" style="color:var(--cyan);text-decoration:none">Sign in on openAW to create your own blog →</a>`;
        $("blConfigSiteBtn").hidden = true;
        $("blSyncBtn").hidden = true;
        $("blNewBtn").hidden = true;
      }

      renderList();
    } catch (err) {
      showBanner(`Failed to load publication '${state.site}': ${err.message}`, "err");
    }
  }

  function renderList() {
    const listEl = $("blList");
    const engLbl = (state.siteObj && state.siteObj.eng_label) || "Engineering";
    const jrnLbl = (state.siteObj && state.siteObj.journal_label) || "Journal";
    if (!state.posts.length) {
      listEl.innerHTML = `<div class="bl-empty">No posts in ${esc(state.site)} yet.${state.canManage ? ' Click "+ New Post" or "Sync Feeds".' : ""}</div>`;
      return;
    }
    listEl.innerHTML = state.posts.map((p) => {
      const isEng = p.track === "engineering";
      const trackPill = isEng
        ? `<span class="bl-pill bl-pill-eng">${esc(engLbl)}</span>`
        : `<span class="bl-pill bl-pill-jrn">${esc(jrnLbl)}</span>`;
      const subPill = p.substack_sync === "synced"
        ? `<span class="bl-pill bl-pill-jrn">Substack ✓</span>`
        : p.substack_sync === "auto"
          ? `<span class="bl-pill bl-pill-sub">Substack RSS</span>`
          : "";
      const flipBtn = state.canManage
        ? `<button type="button" class="bl-flip-btn" data-flip="${esc(p.slug)}" data-next="${isEng ? "journal" : "engineering"}">→ ${esc(isEng ? jrnLbl : engLbl)}</button>`
        : "";
      const dateStr = (p.published_at || p.updated_at || "").slice(0, 10);
      return `<div class="bl-row${state.selectedSlug === p.slug ? " is-selected" : ""}" data-slug="${esc(p.slug)}">
        <div class="bl-row-top">
          ${trackPill}
          <span class="bl-pill bl-pill-st">${esc(p.status)}</span>
          ${subPill}
          ${flipBtn}
        </div>
        <div class="bl-row-title">${esc(p.title)}</div>
        <div class="bl-row-meta">
          <span>${esc(dateStr)} · ${(p.tags || []).slice(0, 3).map(esc).join(", ")}</span>
          <span>${esc(p.slug.slice(0, 28))}</span>
        </div>
      </div>`;
    }).join("");
  }

  async function selectPost(slug) {
    state.selectedSlug = slug;
    state.isNew = false;
    renderList();
    try {
      const data = await api(`/api/blogs/${encodeURIComponent(slug)}?site=${encodeURIComponent(state.site)}`, { headers: {} });
      populateForm(data.post, false);
    } catch (err) {
      showBanner(`Could not open ${slug}: ${err.message}`, "err");
    }
  }

  function populateForm(post, isNew) {
    $("blEditorEmpty").hidden = true;
    $("blForm").hidden = false;
    $("fModeBadge").textContent = isNew ? "New Post" : (state.canManage ? "Edit Post" : "Read Only");
    $("fSourceBadge").textContent = post.source ? `site=${state.site} · source=${post.source}${post.track_pinned ? " · track pinned" : ""}` : `site=${state.site}`;
    $("fTitle").value = post.title || "";
    $("fSlug").value = post.slug || "";
    $("fSlug").readOnly = !isNew;
    $("fTrack").value = post.track || "engineering";
    $("fStatus").value = post.status || "draft";
    $("fSubstackSync").value = post.substack_sync || (post.track === "journal" ? "auto" : "skip");
    $("fPubAt").value = post.published_at || "";
    $("fTags").value = (post.tags || []).join(", ");
    $("fSubstackUrl").value = post.substack_url || "";
    $("fCoverImage").value = post.cover_image || "";
    updateCoverPreview(post.cover_image || "");
    $("fExcerpt").value = post.excerpt || "";
    $("fBody").value = post.content_md || "";

    const hLink = $("fHostedLink");
    if (post.hosted_url && !isNew && post.status === "published") {
      hLink.href = post.hosted_url;
      hLink.hidden = false;
    } else hLink.hidden = true;

    const canLink = $("fCanonicalLink");
    if (post.canonical_url && !isNew && post.canonical_url !== post.hosted_url) {
      canLink.href = post.canonical_url;
      canLink.hidden = false;
    } else canLink.hidden = true;

    const subLink = $("fSubstackLink");
    if (post.substack_url) {
      subLink.href = post.substack_url;
      subLink.hidden = false;
    } else subLink.hidden = true;

    const mdLink = $("fMdLink");
    if (post.markdown_url && !isNew && post.status === "published") {
      mdLink.href = post.markdown_url;
      mdLink.hidden = false;
    } else mdLink.hidden = true;

    const editable = state.canManage;
    for (const id of ["fTitle", "fTrack", "fStatus", "fSubstackSync", "fPubAt", "fTags", "fSubstackUrl", "fCoverImage", "fExcerpt", "fBody"]) {
      $(id).disabled = !editable;
    }
    $("fUploadCoverBtn").hidden = !editable;
    $("fCoverClearBtn").hidden = !editable || !post.cover_image;
    $("fInsertImgBtn").hidden = !editable;
    $("fSaveBtn").hidden = !editable;
    $("fDeleteBtn").hidden = !editable || isNew;
  }

  function updateCoverPreview(url) {
    const clean = String(url || "").trim();
    const wrap = $("fCoverPreviewWrap");
    const img = $("fCoverPreview");
    const clearBtn = $("fCoverClearBtn");
    const safe = clean.startsWith("/api/blogs/sites/") || clean.startsWith("https://");
    if (safe) {
      img.src = clean;
      wrap.hidden = false;
      if (clearBtn) clearBtn.hidden = !state.canManage;
    } else {
      img.removeAttribute("src");
      wrap.hidden = true;
      if (clearBtn) clearBtn.hidden = true;
    }
  }

  const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
  const MAX_IMAGE_BYTES = 750 * 1024;

  async function uploadMediaFile(file) {
    if (!file) return null;
    const ct = String(file.type || "").toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(ct)) {
      throw new Error("Unsupported image type. Use PNG, JPEG, WebP, or GIF.");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(`Image is ${Math.ceil(file.size / 1024)} KB; max allowed is 750 KB.`);
    }
    const buf = await file.arrayBuffer();
    const res = await fetch(
      `/api/blogs/sites/${encodeURIComponent(state.site)}/media?filename=${encodeURIComponent(file.name || "image")}`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": ct },
        body: buf
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = (data && data.error && data.error.message) || data.message || `HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return data;
  }

  function insertMarkdownAtCursor(textarea, snippet) {
    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const val = textarea.value || "";
    textarea.value = val.slice(0, start) + snippet + val.slice(end);
    const pos = start + snippet.length;
    textarea.selectionStart = pos;
    textarea.selectionEnd = pos;
    textarea.focus();
  }

  function updateCnameGuide() {
    const hostEl = $("smCnameHost");
    if (!hostEl) return;
    const val = ($("smCustomDomain").value || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    hostEl.textContent = val || `blog.${state.site || "yoursite"}.com`;
  }

  async function loadWebhookDeliveries() {
    const listEl = $("smDeliveriesList");
    if (!listEl) return;
    listEl.innerHTML = `<div class="bl-muted bl-mono" style="font-size:11.5px">Loading deliveries…</div>`;
    try {
      const data = await api(`/api/blogs/sites/${encodeURIComponent(state.site)}/webhooks/deliveries?limit=25`, { headers: {} });
      const items = Array.isArray(data.deliveries) ? data.deliveries : [];
      $("smDelivCount").textContent = String(items.length);
      if (!items.length) {
        listEl.innerHTML = `<div class="bl-muted bl-mono" style="font-size:11.5px">No webhook deliveries recorded yet.</div>`;
        return;
      }
      listEl.innerHTML = items.map((d) => {
        const cls = d.ok ? "bl-pill-jrn" : "bl-pill-err";
        const statusTxt = d.status_code ? `HTTP ${d.status_code}` : "NET ERR";
        const ts = String(d.created_at || "").slice(0, 19).replace("T", " ") + "Z";
        return `<div class="bl-mini-row">
          <div class="bl-mini-row-main">
            <div class="bl-mini-row-top">
              <span class="bl-pill ${cls}">${esc(statusTxt)}</span>
              <span class="bl-pill bl-pill-eng">${esc(d.event || "post.published")}</span>
              <span class="bl-mono" style="font-size:11px">${esc(d.post_slug || "")}</span>
              <span class="bl-muted bl-mono" style="font-size:11px">${esc(d.duration_ms || 0)}ms · ${esc(ts)}</span>
            </div>
            <div class="bl-mini-row-sub" title="${esc(d.target_url)}">${esc(d.target_url)}${d.response_snippet ? ` — ${esc(d.response_snippet.slice(0, 100))}` : ""}</div>
          </div>
        </div>`;
      }).join("");
    } catch (err) {
      listEl.innerHTML = `<div class="bl-muted bl-mono" style="font-size:11.5px;color:var(--danger)">Failed to load deliveries: ${esc(err.message)}</div>`;
    }
  }

  async function loadSubscribers() {
    const listEl = $("smSubscribersList");
    if (!listEl) return;
    listEl.innerHTML = `<div class="bl-muted bl-mono" style="font-size:11.5px">Loading subscribers…</div>`;
    try {
      const data = await api(`/api/blogs/sites/${encodeURIComponent(state.site)}/subscribers`, { headers: {} });
      const items = Array.isArray(data.subscribers) ? data.subscribers : [];
      $("smSubCount").textContent = `${data.active_count || 0} active`;
      if ($("mSubscribers")) $("mSubscribers").textContent = String(data.active_count || 0);
      if (!items.length) {
        listEl.innerHTML = `<div class="bl-muted bl-mono" style="font-size:11.5px">No subscribers yet. Readers can sign up at /b/${esc(state.site)}.</div>`;
        return;
      }
      listEl.innerHTML = items.map((s) => {
        const cls = s.status === "active" ? "bl-pill-jrn" : "bl-pill-st";
        const ts = String(s.created_at || "").slice(0, 10);
        return `<div class="bl-mini-row">
          <div class="bl-mini-row-main">
            <div class="bl-mini-row-top">
              <span class="bl-mono">${esc(s.email)}</span>
              <span class="bl-pill ${cls}">${esc(s.status)}</span>
              <span class="bl-muted bl-mono" style="font-size:11px">${esc(s.source || "web")} · ${esc(ts)}</span>
            </div>
          </div>
          <button type="button" class="bl-btn bl-btn-sm bl-btn-danger" data-del-sub="${esc(s.id)}">Remove</button>
        </div>`;
      }).join("");
    } catch (err) {
      listEl.innerHTML = `<div class="bl-muted bl-mono" style="font-size:11.5px;color:var(--danger)">Failed to load subscribers: ${esc(err.message)}</div>`;
    }
  }

  async function quickFlipTrack(slug, nextTrack) {
    try {
      showBanner(`Moving ${slug} to ${nextTrack}…`);
      await api(`/api/blogs/${encodeURIComponent(slug)}?site=${encodeURIComponent(state.site)}`, {
        method: "PATCH",
        body: JSON.stringify({ track: nextTrack })
      });
      showBanner(`Moved "${slug}" → ${nextTrack}`, "ok");
      await loadPosts();
      if (state.selectedSlug === slug) await selectPost(slug);
    } catch (err) {
      showBanner(`Track update failed: ${err.message}`, "err");
    }
  }

  function openSiteModal(mode) {
    state.modalMode = mode;
    const isEdit = mode === "edit" && state.siteObj;
    const s = isEdit ? state.siteObj : {};
    $("smTitle").textContent = isEdit ? `Configure Publication: ${s.name}` : "Create Your Dual-Blog Publication";
    $("smName").value = s.name || "";
    $("smSlug").value = s.slug || "";
    $("smSlug").readOnly = Boolean(isEdit);
    $("smDesc").value = s.description || "";
    $("smHosting").value = s.hosting_mode || "openaw_hosted";
    $("smProject").value = s.project_slug || "";
    $("smSubstackUrl").value = s.substack_url || "";
    $("smSubstackTrack").value = s.substack_track || "journal";
    $("smWebsiteUrl").value = s.website_url || "";
    $("smImportRss").value = s.import_rss_url || "";
    $("smWebhook").value = s.publish_webhook_url || "";
    $("smSocialWebhook").value = s.social_webhook_url || "";
    $("smCustomDomain").value = s.custom_domain || "";
    $("smRepo").value = s.github_repo || "";
    $("smEngLabel").value = s.eng_label || "Engineering";
    $("smJrnLabel").value = s.journal_label || "Journal";
    $("smWebhookSecret").value = s.webhook_secret || "";
    $("smSecretSection").hidden = !isEdit;
    $("smWebhooksPanel").hidden = !isEdit;
    $("smSubscribersPanel").hidden = !isEdit;
    updateCnameGuide();
    $("blSiteModal").hidden = false;
    if (isEdit) {
      loadWebhookDeliveries();
      loadSubscribers();
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    $("blSiteSelect").addEventListener("change", (e) => {
      state.site = e.target.value || "aitherium";
      state.selectedSlug = null;
      state.isNew = false;
      $("blForm").hidden = true;
      $("blEditorEmpty").hidden = false;
      try { history.replaceState(null, "", `?site=${encodeURIComponent(state.site)}`); } catch (_) {}
      loadPosts();
    });

    $("blCreateSiteBtn").addEventListener("click", () => openSiteModal("create"));
    $("blConfigSiteBtn").addEventListener("click", () => openSiteModal("edit"));
    $("smCloseBtn").addEventListener("click", () => { $("blSiteModal").hidden = true; });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("blSiteModal").hidden) $("blSiteModal").hidden = true;
    });

    $("smCustomDomain").addEventListener("input", updateCnameGuide);

    $("smCopySecretBtn").addEventListener("click", async () => {
      const val = $("smWebhookSecret").value || "";
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        showBanner("Copied HMAC webhook signing secret to clipboard", "ok");
      } catch {
        $("smWebhookSecret").select();
        showBanner("Select and copy the signing secret above", "ok");
      }
    });

    $("smRotateSecretBtn").addEventListener("click", async () => {
      if (!confirm(`Rotate webhook signing secret for "${state.site}"? Receivers must be updated with the new secret.`)) return;
      try {
        const res = await api(`/api/blogs/sites/${encodeURIComponent(state.site)}`, {
          method: "PATCH",
          body: JSON.stringify({ rotate_webhook_secret: true })
        });
        state.siteObj = res.site;
        $("smWebhookSecret").value = res.site.webhook_secret || "";
        showBanner("Rotated HMAC webhook signing secret", "ok");
      } catch (err) {
        showBanner(`Secret rotation failed: ${err.message}`, "err");
      }
    });

    $("smRefreshDeliveriesBtn").addEventListener("click", loadWebhookDeliveries);

    $("smTestWebhookBtn").addEventListener("click", async () => {
      const btn = $("smTestWebhookBtn");
      btn.disabled = true;
      try {
        const typedPub = $("smWebhook").value.trim();
        const typedSoc = $("smSocialWebhook").value.trim();
        const body = typedPub && typedPub !== (state.siteObj && state.siteObj.publish_webhook_url)
          ? { target_url: typedPub }
          : typedSoc && !typedPub
            ? { target_url: typedSoc }
            : { target: "all" };
        const res = await api(`/api/blogs/sites/${encodeURIComponent(state.site)}/webhooks/test`, {
          method: "POST",
          body: JSON.stringify(body)
        });
        const first = (res.deliveries || [])[0];
        showBanner(
          res.ok
            ? `Test webhook delivered (${first ? `HTTP ${first.status_code} · ${first.duration_ms}ms` : "OK"})`
            : `Test webhook returned ${first ? `HTTP ${first.status_code || "ERR"}` : "error"}`,
          res.ok ? "ok" : "err"
        );
        await loadWebhookDeliveries();
      } catch (err) {
        showBanner(`Test webhook failed: ${err.message}`, "err");
      } finally {
        btn.disabled = false;
      }
    });

    $("smRefreshSubsBtn").addEventListener("click", loadSubscribers);

    $("smExportCsvBtn").addEventListener("click", async () => {
      try {
        const res = await fetch(`/api/blogs/sites/${encodeURIComponent(state.site)}/subscribers?format=csv`, {
          credentials: "same-origin"
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${state.site}-subscribers.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showBanner(`Exported ${state.site}-subscribers.csv`, "ok");
      } catch (err) {
        showBanner(`CSV export failed: ${err.message}`, "err");
      }
    });

    $("smSubscribersList").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-del-sub]");
      if (!btn) return;
      const subId = btn.dataset.delSub;
      if (!confirm("Remove this subscriber from the newsletter list?")) return;
      try {
        await api(`/api/blogs/sites/${encodeURIComponent(state.site)}/subscribers/${encodeURIComponent(subId)}`, {
          method: "DELETE"
        });
        showBanner("Subscriber removed", "ok");
        await loadSubscribers();
      } catch (err) {
        showBanner(`Remove failed: ${err.message}`, "err");
      }
    });

    $("fCoverImage").addEventListener("input", (e) => updateCoverPreview(e.target.value));
    $("fCoverClearBtn").addEventListener("click", () => {
      $("fCoverImage").value = "";
      updateCoverPreview("");
    });
    $("fUploadCoverBtn").addEventListener("click", () => $("fCoverFile").click());
    $("fCoverFile").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const btn = $("fUploadCoverBtn");
      btn.disabled = true;
      showBanner(`Uploading cover image "${file.name}"…`);
      try {
        const uploaded = await uploadMediaFile(file);
        $("fCoverImage").value = uploaded.url;
        updateCoverPreview(uploaded.url);
        showBanner(`Uploaded cover "${uploaded.filename}" (${Math.ceil(uploaded.byte_size / 1024)} KB)`, "ok");
      } catch (err) {
        showBanner(`Cover upload failed: ${err.message}`, "err");
      } finally {
        btn.disabled = false;
      }
    });

    $("fInsertImgBtn").addEventListener("click", () => $("fInlineImgFile").click());
    $("fInlineImgFile").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const btn = $("fInsertImgBtn");
      btn.disabled = true;
      showBanner(`Uploading image "${file.name}"…`);
      try {
        const uploaded = await uploadMediaFile(file);
        const alt = (uploaded.filename || "image").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
        insertMarkdownAtCursor($("fBody"), `\n![${alt}](${uploaded.url})\n`);
        showBanner(`Inserted image "${uploaded.filename}" (${Math.ceil(uploaded.byte_size / 1024)} KB)`, "ok");
      } catch (err) {
        showBanner(`Image upload failed: ${err.message}`, "err");
      } finally {
        btn.disabled = false;
      }
    });

    $("blSiteForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        name: $("smName").value.trim(),
        slug: $("smSlug").value.trim(),
        description: $("smDesc").value.trim(),
        hosting_mode: $("smHosting").value,
        project_slug: $("smProject").value.trim(),
        substack_url: $("smSubstackUrl").value.trim(),
        substack_track: $("smSubstackTrack").value,
        website_url: $("smWebsiteUrl").value.trim(),
        import_rss_url: $("smImportRss").value.trim(),
        publish_webhook_url: $("smWebhook").value.trim(),
        social_webhook_url: $("smSocialWebhook").value.trim(),
        custom_domain: $("smCustomDomain").value.trim(),
        github_repo: $("smRepo").value.trim(),
        eng_label: $("smEngLabel").value.trim() || "Engineering",
        journal_label: $("smJrnLabel").value.trim() || "Journal"
      };
      try {
        const res = state.modalMode === "create"
          ? await api("/api/blogs/sites", { method: "POST", body: JSON.stringify(payload) })
          : await api(`/api/blogs/sites/${encodeURIComponent(state.site)}`, { method: "PATCH", body: JSON.stringify(payload) });
        $("blSiteModal").hidden = true;
        state.site = res.site.slug;
        try { history.replaceState(null, "", `?site=${encodeURIComponent(state.site)}`); } catch (_) {}
        showBanner(`Publication "${res.site.name}" ready at /b/${res.site.slug}`, "ok");
        await loadSites();
        await loadPosts();
      } catch (err) {
        showBanner(`Publication save failed: ${err.message}`, "err");
      }
    });

    document.querySelectorAll(".bl-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".bl-tab").forEach((b) => {
          b.classList.remove("is-active");
          b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("is-active");
        btn.setAttribute("aria-selected", "true");
        state.track = btn.dataset.track || "";
        loadPosts();
      });
    });

    document.querySelectorAll(".bl-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".bl-chip").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.status = btn.dataset.status || "";
        loadPosts();
      });
    });

    let searchTimer = null;
    $("blSearch").addEventListener("input", (e) => {
      state.q = e.target.value || "";
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadPosts, 180);
    });

    $("blList").addEventListener("click", (e) => {
      const flip = e.target.closest("[data-flip]");
      if (flip) {
        e.stopPropagation();
        quickFlipTrack(flip.dataset.flip, flip.dataset.next);
        return;
      }
      const row = e.target.closest("[data-slug]");
      if (row) selectPost(row.dataset.slug);
    });

    $("blNewBtn").addEventListener("click", () => {
      state.selectedSlug = null;
      state.isNew = true;
      renderList();
      populateForm({ track: state.track || "journal", status: "draft", substack_sync: "auto", tags: [] }, true);
    });

    $("fTrack").addEventListener("change", () => {
      if (!$("fSubstackUrl").value.trim()) {
        const subTrack = (state.siteObj && state.siteObj.substack_track) || "journal";
        const auto = subTrack === "both" || subTrack === $("fTrack").value;
        $("fSubstackSync").value = auto ? "auto" : "skip";
      }
    });

    $("blSyncBtn").addEventListener("click", async () => {
      const btn = $("blSyncBtn");
      btn.disabled = true;
      showBanner(`Syncing RSS & Substack feeds for ${state.site}…`);
      try {
        const res = await api("/api/blogs/sync", { method: "POST", body: JSON.stringify({ site: state.site }) });
        showBanner(
          `Synced ${res.veil_count} RSS items (${res.engineering_count} Eng, ${res.journal_count} Journal · ${res.substack_matched} matched on Substack)`,
          "ok"
        );
        await loadPosts();
      } catch (err) {
        showBanner(`Sync failed: ${err.message}`, "err");
      } finally {
        btn.disabled = false;
      }
    });

    $("blForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.canManage) return;
      const payload = {
        site: state.site,
        title: $("fTitle").value.trim(),
        slug: $("fSlug").value.trim() || undefined,
        track: $("fTrack").value,
        status: $("fStatus").value,
        substack_sync: $("fSubstackSync").value,
        published_at: $("fPubAt").value.trim(),
        tags: $("fTags").value.split(",").map((s) => s.trim()).filter(Boolean),
        substack_url: $("fSubstackUrl").value.trim(),
        cover_image: $("fCoverImage").value.trim(),
        excerpt: $("fExcerpt").value.trim(),
        content_md: $("fBody").value
      };
      try {
        const res = state.isNew
          ? await api("/api/blogs", { method: "POST", body: JSON.stringify(payload) })
          : await api(`/api/blogs/${encodeURIComponent(state.selectedSlug)}?site=${encodeURIComponent(state.site)}`, { method: "PATCH", body: JSON.stringify(payload) });
        state.selectedSlug = res.post.slug;
        state.isNew = false;
        showBanner(`Saved "${res.post.title}" (${res.post.track} · ${res.post.status})`, "ok");
        await loadPosts();
        populateForm(res.post, false);
      } catch (err) {
        showBanner(`Save failed: ${err.message}`, "err");
      }
    });

    $("fDeleteBtn").addEventListener("click", async () => {
      if (!state.canManage || !state.selectedSlug) return;
      if (!confirm(`Delete "${state.selectedSlug}" from ${state.site}?`)) return;
      try {
        await api(`/api/blogs/${encodeURIComponent(state.selectedSlug)}?site=${encodeURIComponent(state.site)}`, { method: "DELETE" });
        showBanner(`Deleted "${state.selectedSlug}"`, "ok");
        state.selectedSlug = null;
        $("blForm").hidden = true;
        $("blEditorEmpty").hidden = false;
        await loadPosts();
      } catch (err) {
        showBanner(`Delete failed: ${err.message}`, "err");
      }
    });

    await loadSites();
    await loadPosts();
  });
})();
