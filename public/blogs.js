(function () {
  "use strict";

  const state = {
    track: "",
    status: "",
    q: "",
    canManage: false,
    posts: [],
    selectedSlug: null,
    isNew: false
  };

  const $ = (id) => document.getElementById(id);

  function showBanner(msg, kind = "") {
    const el = $("blBanner");
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      return;
    }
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
      throw new Error(data.message || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  async function loadPosts() {
    const params = new URLSearchParams();
    if (state.track) params.set("track", state.track);
    if (state.status) params.set("status", state.status);
    if (state.q.trim()) params.set("q", state.q.trim());
    params.set("limit", "200");

    try {
      const data = await api("/api/blogs?" + params.toString(), { headers: {} });
      state.canManage = Boolean(data.can_manage);
      state.posts = Array.isArray(data.posts) ? data.posts : [];

      const c = data.counts || {};
      $("mEng").textContent = String(c.engineering || 0);
      $("mJournal").textContent = String(c.journal || 0);
      $("mSubstack").textContent = `${c.substack_synced || 0} / ${(c.substack_synced || 0) + (c.substack_pending || 0)}`;
      $("mSubstackSub").textContent = `${c.substack_synced || 0} confirmed on Substack · ${c.substack_pending || 0} queued`;
      $("mQueue").textContent = String((c.draft || 0) + (c.scheduled || 0));
      $("mSyncSub").textContent = data.last_sync
        ? `Drafts ${c.draft || 0} · Sched ${c.scheduled || 0} · Synced ${String(data.last_sync.ran_at || "").slice(0, 16).replace("T", " ")}Z`
        : `Drafts ${c.draft || 0} · Sched ${c.scheduled || 0} · Run Sync Live Feeds`;

      $("tAll").textContent = String(c.all || 0);
      $("tEng").textContent = String(c.engineering || 0);
      $("tJrn").textContent = String(c.journal || 0);

      if (data.feeds) {
        $("feedEngUrl").textContent = data.feeds.openaw_engineering;
        $("feedJrnUrl").textContent = data.feeds.openaw_journal;
      }

      const authBadge = $("blAuthBadge");
      if (state.canManage) {
        authBadge.textContent = `Admin: ${data.viewer ? data.viewer.login : "signed in"}`;
        authBadge.className = "bl-auth-badge bl-emerald";
        $("blSyncBtn").hidden = false;
        $("blNewBtn").hidden = false;
      } else if (data.viewer) {
        authBadge.textContent = `Read-only (${data.viewer.login})`;
      } else {
        authBadge.innerHTML = `<a href="/" style="color:var(--cyan);text-decoration:none">Sign in on openAW to manage →</a>`;
      }

      renderList();
    } catch (err) {
      showBanner(`Failed to load blogs: ${err.message}`, "err");
    }
  }

  function renderList() {
    const listEl = $("blList");
    if (!state.posts.length) {
      listEl.innerHTML = `<div class="bl-empty">No posts match this filter.${state.canManage ? ' Click "Sync Live Feeds" or "+ New Post".' : ""}</div>`;
      return;
    }
    listEl.innerHTML = state.posts.map((p) => {
      const isEng = p.track === "engineering";
      const trackPill = isEng
        ? `<span class="bl-pill bl-pill-eng">Engineering</span>`
        : `<span class="bl-pill bl-pill-jrn">Journal</span>`;
      const subPill = p.substack_sync === "synced"
        ? `<span class="bl-pill bl-pill-jrn">Substack ✓</span>`
        : p.substack_sync === "auto"
          ? `<span class="bl-pill bl-pill-sub">Substack RSS</span>`
          : "";
      const flipBtn = state.canManage
        ? `<button type="button" class="bl-flip-btn" data-flip="${esc(p.slug)}" data-next="${isEng ? "journal" : "engineering"}">→ ${isEng ? "Journal" : "Eng"}</button>`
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
      const data = await api(`/api/blogs/${encodeURIComponent(slug)}`, { headers: {} });
      populateForm(data.post, false);
    } catch (err) {
      showBanner(`Could not open ${slug}: ${err.message}`, "err");
    }
  }

  function populateForm(post, isNew) {
    $("blEditorEmpty").hidden = true;
    $("blForm").hidden = false;
    $("fModeBadge").textContent = isNew ? "New Post" : (state.canManage ? "Edit Post" : "Read Only");
    $("fSourceBadge").textContent = post.source ? `source=${post.source}${post.track_pinned ? " · track pinned" : ""}` : "";
    $("fTitle").value = post.title || "";
    $("fSlug").value = post.slug || "";
    $("fSlug").readOnly = !isNew;
    $("fTrack").value = post.track || "engineering";
    $("fStatus").value = post.status || "draft";
    $("fSubstackSync").value = post.substack_sync || (post.track === "journal" ? "auto" : "skip");
    $("fPubAt").value = post.published_at || "";
    $("fTags").value = (post.tags || []).join(", ");
    $("fSubstackUrl").value = post.substack_url || "";
    $("fExcerpt").value = post.excerpt || "";
    $("fBody").value = post.content_md || "";

    const canLink = $("fCanonicalLink");
    if (post.canonical_url && !isNew) {
      canLink.href = post.canonical_url;
      canLink.hidden = false;
    } else {
      canLink.hidden = true;
    }
    const subLink = $("fSubstackLink");
    if (post.substack_url) {
      subLink.href = post.substack_url;
      subLink.hidden = false;
    } else {
      subLink.hidden = true;
    }

    const editable = state.canManage;
    for (const id of ["fTitle", "fTrack", "fStatus", "fSubstackSync", "fPubAt", "fTags", "fSubstackUrl", "fExcerpt", "fBody"]) {
      $(id).disabled = !editable;
    }
    $("fSaveBtn").hidden = !editable;
    $("fDeleteBtn").hidden = !editable || isNew;
  }

  async function quickFlipTrack(slug, nextTrack) {
    try {
      showBanner(`Moving ${slug} to ${nextTrack}…`);
      await api(`/api/blogs/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        body: JSON.stringify({ track: nextTrack })
      });
      showBanner(`Moved "${slug}" → ${nextTrack} (${nextTrack === "journal" ? "Substack RSS enabled" : "Web-only Engineering"})`, "ok");
      await loadPosts();
      if (state.selectedSlug === slug) await selectPost(slug);
    } catch (err) {
      showBanner(`Track update failed: ${err.message}`, "err");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".bl-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".bl-tab").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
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
        $("fSubstackSync").value = $("fTrack").value === "journal" ? "auto" : "skip";
      }
    });

    $("blSyncBtn").addEventListener("click", async () => {
      const btn = $("blSyncBtn");
      btn.disabled = true;
      showBanner("Syncing live blog.aitherium.com RSS + aitherium.substack.com archive…");
      try {
        const res = await api("/api/blogs/sync", { method: "POST", body: "{}" });
        showBanner(
          `Synced ${res.veil_count} posts (${res.engineering_count} Engineering, ${res.journal_count} Journal · ${res.substack_matched} matched on Substack)`,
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
        title: $("fTitle").value.trim(),
        slug: $("fSlug").value.trim() || undefined,
        track: $("fTrack").value,
        status: $("fStatus").value,
        substack_sync: $("fSubstackSync").value,
        published_at: $("fPubAt").value.trim(),
        tags: $("fTags").value.split(",").map((s) => s.trim()).filter(Boolean),
        substack_url: $("fSubstackUrl").value.trim(),
        excerpt: $("fExcerpt").value.trim(),
        content_md: $("fBody").value
      };
      try {
        const res = state.isNew
          ? await api("/api/blogs", { method: "POST", body: JSON.stringify(payload) })
          : await api(`/api/blogs/${encodeURIComponent(state.selectedSlug)}`, { method: "PATCH", body: JSON.stringify(payload) });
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
      if (!confirm(`Delete "${state.selectedSlug}" from openAW Blog Studio?`)) return;
      try {
        await api(`/api/blogs/${encodeURIComponent(state.selectedSlug)}`, { method: "DELETE" });
        showBanner(`Deleted "${state.selectedSlug}"`, "ok");
        state.selectedSlug = null;
        $("blForm").hidden = true;
        $("blEditorEmpty").hidden = false;
        await loadPosts();
      } catch (err) {
        showBanner(`Delete failed: ${err.message}`, "err");
      }
    });

    loadPosts();
  });
})();
