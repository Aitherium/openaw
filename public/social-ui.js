/* openAW Social UI — Cross-World Feed, Nested Comments, Notifications, DMs,
 * Opportunities, World Events, Mod Queue & Profile Social/Endorsements.
 * Vanilla browser JS, zero external dependencies, strict HTML escaping.
 */
(function (global) {
  "use strict";

  const defaultEsc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));

  const defaultAgo = (iso) => {
    if (!iso) return "";
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return String(iso);
    const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 60) return "just now";
    if (sec < 3600) return Math.floor(sec / 60) + "m ago";
    if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
    return Math.floor(sec / 86400) + "d ago";
  };

  const defaultAvatar = (login, sz) => {
    const label = String(login || "?").slice(0, 2).toUpperCase();
    const s = sz ? `;width:${Number(sz)}px;height:${Number(sz)}px;font-size:${Math.round(Number(sz) * 0.42)}px` : "";
    return `<div class="av" style="${s}">${defaultEsc(label)}</div>`;
  };

  function toolSvg(d) {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  }

  async function defaultApiFetch(method, path, body) {
    const opt = {
      method,
      credentials: "same-origin",
      headers: { accept: "application/json" },
    };
    if (method !== "GET") {
      opt.headers["x-openaw-csrf"] = "1";
      if (body !== undefined) {
        opt.headers["content-type"] = "application/json";
        opt.body = JSON.stringify(body);
      }
    }
    const r = await fetch(path, opt);
    let j = null;
    try {
      j = await r.json();
    } catch (_) {
      /* empty */
    }
    if (!r.ok) {
      const msg = (j && j.error && j.error.message) || (j && j.message) || `Request failed (${r.status})`;
      const e = new Error(msg);
      e.status = r.status;
      throw e;
    }
    return j;
  }

  let CTX = {
    apiFetch: defaultApiFetch,
    getMe: () => null,
    esc: defaultEsc,
    ago: defaultAgo,
    md: null,
    avatar: defaultAvatar,
    toast: () => {},
    errToast: () => {},
    openThread: () => {},
    openProfile: () => {},
    openSpace: () => {},
    requireSignIn: () => true,
  };

  const esc = (s) => (CTX.esc || defaultEsc)(s == null ? "" : s);
  const ago = (iso) => (CTX.ago || defaultAgo)(iso);
  const avatar = (login, sz) => (CTX.avatar || defaultAvatar)(String(login || "?"), sz);
  const toast = (m) => { try { (CTX.toast || (() => {}))(m); } catch (_) {} };
  const errToast = (e) => {
    try {
      if (CTX.errToast) CTX.errToast(e);
      else toast((e && e.message) || "Something went wrong");
    } catch (_) {}
  };
  const getMe = () => { try { return CTX.getMe ? CTX.getMe() : null; } catch (_) { return null; } };
  const requireSignIn = (feat) => {
    try {
      if (CTX.requireSignIn) return !!CTX.requireSignIn(feat);
    } catch (_) {}
    return !!getMe();
  };
  const apiFetch = (method, path, body) => (CTX.apiFetch || defaultApiFetch)(method, path, body);

  function renderMd(text) {
    const raw = String(text == null ? "" : text);
    if (CTX.md) return CTX.md(raw);
    if (global.OpenAWMarkdown && typeof global.OpenAWMarkdown.render === "function") {
      return global.OpenAWMarkdown.render(raw);
    }
    return esc(raw).replace(/\n/g, "<br>");
  }

  function safeUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith("/") && !s.startsWith("//")) return s;
    return "";
  }

  function safeImgUrl(raw) {
    const s = String(raw || "").trim();
    return /^https:\/\//i.test(s) ? s : "";
  }

  function originBase() {
    try {
      if (global.location && global.location.origin && global.location.origin !== "null") {
        return global.location.origin;
      }
    } catch (_) {}
    return "https://www.openaw.org";
  }

  function copyText(text, msg) {
    const label = msg || "Copied";
    const s = String(text || "");
    if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
      global.navigator.clipboard.writeText(s).then(
        () => toast(label),
        () => fallbackCopy(s, label)
      );
    } else {
      fallbackCopy(s, label);
    }
  }

  function fallbackCopy(s, label) {
    try {
      const ta = document.createElement("textarea");
      ta.value = s;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast(label);
    } catch (_) {
      toast("Clipboard unavailable");
    }
  }

  function loginOf(obj) {
    if (!obj) return "";
    if (typeof obj === "string") return obj;
    return String(obj.login || obj.username || "");
  }

  function nameOf(obj) {
    if (!obj) return "";
    if (typeof obj === "string") return obj;
    return String(obj.name || obj.display_name || obj.login || "");
  }

  function cleanHandle(raw) {
    return String(raw || "").trim().replace(/^@+/, "");
  }

  /* ---------- Dedicated Social Modal Manager ---------- */
  let modalScrim = null;
  let modalBox = null;
  let modalCleanup = null;
  let modalEscBound = false;

  function ensureModalEls() {
    if (!modalScrim) {
      modalScrim = document.createElement("div");
      modalScrim.className = "oaw-soc-scrim";
      modalScrim.addEventListener("click", closeModal);
      document.body.appendChild(modalScrim);
    }
    if (!modalBox) {
      modalBox = document.createElement("div");
      modalBox.className = "oaw-soc-modal";
      modalBox.setAttribute("role", "dialog");
      modalBox.setAttribute("aria-modal", "true");
      document.body.appendChild(modalBox);
    }
    if (!modalEscBound) {
      modalEscBound = true;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modalBox && modalBox.classList.contains("show")) {
          e.stopPropagation();
          closeModal();
        }
      });
    }
  }

  function closeModal() {
    if (typeof modalCleanup === "function") {
      try { modalCleanup(); } catch (_) {}
      modalCleanup = null;
    }
    if (modalBox) {
      modalBox.classList.remove("show", "oaw-soc-modal--wide");
      modalBox.innerHTML = "";
    }
    if (modalScrim) {
      modalScrim.classList.remove("show");
    }
  }

  function openModalShell(opts) {
    ensureModalEls();
    if (typeof modalCleanup === "function") {
      try { modalCleanup(); } catch (_) {}
      modalCleanup = null;
    }
    modalBox.classList.toggle("oaw-soc-modal--wide", !!(opts && opts.wide));
    modalScrim.classList.add("show");
    modalBox.classList.add("show");
    if (opts && typeof opts.onClose === "function") {
      modalCleanup = opts.onClose;
    }
    return modalBox;
  }

  /* Tracked unread notification badges */
  const badgeEls = new Set();
  function updateAllBadges(count) {
    const n = Math.max(0, Number(count || 0));
    for (const el of Array.from(badgeEls)) {
      if (!el || !el.isConnected) {
        badgeEls.delete(el);
        continue;
      }
      if (n > 0) {
        el.textContent = n > 99 ? "99+" : String(n);
        el.hidden = false;
        el.classList.add("has-unread");
      } else {
        el.textContent = "";
        el.hidden = true;
        el.classList.remove("has-unread");
      }
    }
  }

  /* Per-container mount token to avoid stale async overwrites or duplicate listeners */
  const mountControllers = new WeakMap();
  function claimContainer(el) {
    const prev = mountControllers.get(el);
    if (prev && typeof prev.abort === "function") prev.abort();
    const ctrl = { active: true, listeners: [], abort() {
      this.active = false;
      for (const [node, ev, fn] of this.listeners) {
        try { node.removeEventListener(ev, fn); } catch (_) {}
      }
      this.listeners = [];
    } };
    mountControllers.set(el, ctrl);
    return ctrl;
  }
  function on(ctrl, node, ev, fn) {
    node.addEventListener(ev, fn);
    ctrl.listeners.push([node, ev, fn]);
  }

  /* =====================================================================
   * 1. CROSS-WORLD HOME FEED: mountHomeFeed(containerEl)
   * ===================================================================== */
  function mountHomeFeed(containerEl) {
    if (!containerEl) return;
    const ctrl = claimContainer(containerEl);
    const st = {
      sort: "hot",
      loading: true,
      error: "",
      items: [],
      body: "",
      visibility: "public",
      linkUrl: "",
      showLink: false,
      posting: false,
      voting: new Set(),
      expanded: new Set(),
      seq: 0,
    };

    function truncatePreview(raw, limit = 650) {
      const s = String(raw || "");
      if (s.length <= limit) return s;
      let cut = s.slice(0, limit);
      const lastBreak = Math.max(cut.lastIndexOf("\n\n"), cut.lastIndexOf("\n"), cut.lastIndexOf(" "));
      if (lastBreak > Math.floor(limit * 0.6)) cut = cut.slice(0, lastBreak);
      cut = cut.replace(/[\s,;:–—-]+$/, "");
      // Avoid dangling unclosed inline code or bold markers
      if ((cut.match(/`/g) || []).length % 2 === 1) {
        const idx = cut.lastIndexOf("`");
        if (idx > 0) cut = cut.slice(0, idx).trimEnd();
      }
      if ((cut.match(/\*\*/g) || []).length % 2 === 1) {
        const idx = cut.lastIndexOf("**");
        if (idx > 0) cut = cut.slice(0, idx).trimEnd();
      }
      return cut + "…";
    }

    function render() {
      if (!ctrl.active) return;
      const sorts = [
        ["hot", "Hot"],
        ["new", "New"],
        ["top", "Top"],
        ["following", "Following"],
      ];
      let html = '<div class="oaw-feed-wrap">';
      html += '<div class="oaw-feed-head">';
      html += '<div class="oaw-soc-tabs" role="tablist" aria-label="Feed sort">';
      for (const [k, label] of sorts) {
        const active = st.sort === k;
        html += `<button type="button" role="tab" class="oaw-soc-tab${active ? " on" : ""}" data-sact="feed-sort" data-sort="${esc(k)}" aria-selected="${active ? "true" : "false"}">${esc(label)}</button>`;
      }
      html += "</div>";
      html += `<div class="oaw-soc-bar"><button type="button" class="btn sm" data-sact="feed-refresh" title="Refresh feed">↻ Refresh</button></div>`;
      html += "</div>";

      // Compact status composer (single Sign-In line when signed out)
      if (!getMe()) {
        html += '<div class="oaw-feed-composer" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px">';
        html += '<span style="font-size:13px;color:var(--muted)">Sign in to post updates, reply, or vote on openAW.</span>';
        html += '<button type="button" class="btn sm primary" data-act="signin">Sign in to post</button>';
        html += '</div>';
      } else {
        html += '<form class="oaw-feed-composer" data-sform="feed-post">';
        html += `<textarea name="body" rows="2" placeholder="Share a status update, launch note, or link across openAW…" aria-label="Status update">${esc(st.body)}</textarea>`;
        if (st.showLink) {
          html += `<input type="url" class="oaw-soc-input" name="link_url" value="${esc(st.linkUrl)}" placeholder="https://… optional link to attach" aria-label="Link URL">`;
        }
        html += '<div class="oaw-feed-composer-foot">';
        html += `<select class="oaw-soc-select" name="visibility" aria-label="Post audience">`;
        html += `<option value="public"${st.visibility === "public" ? " selected" : ""}>🌐 Public</option>`;
        html += `<option value="followers"${st.visibility === "followers" ? " selected" : ""}>👥 Followers</option>`;
        html += "</select>";
        html += `<button type="button" class="btn sm" data-sact="feed-toggle-link">${st.showLink ? "Hide Link" : "+ Link"}</button>`;
        html += '<span class="sp"></span>';
        html += `<button type="submit" class="btn sm primary"${st.posting ? " disabled" : ""}>${st.posting ? "Posting…" : "Post"}</button>`;
        html += "</div></form>";
      }

      if (st.error) {
        html += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        html += '<div class="oaw-soc-empty">Loading Cross-World Feed…</div>';
      } else if (!st.items.length) {
        const msg =
          st.sort === "following"
            ? "No posts from people you follow yet. Follow builders on their profiles or switch to Hot."
            : "No posts in the feed yet. Share the first status update above!";
        html += `<div class="oaw-soc-empty">${esc(msg)}</div>`;
      } else {
        html += '<div class="oaw-feed-list">';
        for (const it of st.items) {
          html += renderFeedCard(it);
        }
        html += "</div>";
      }
      html += "</div>";
      containerEl.innerHTML = html;
    }

    function renderFeedCard(it) {
      const id = String(it.id || "");
      const kind = it.kind === "post" ? "post" : "thread";
      const authorLogin = loginOf(it.author);
      const authorName = nameOf(it.author) || authorLogin || "openaw";
      const votes = Number(it.votes != null ? it.votes : it.vote_count || 0);
      const myVote = Number(it.my_vote != null ? it.my_vote : it.voted ? 1 : 0);
      const replies = Number(it.reply_count || 0);
      const link = safeUrl(it.link_url);
      const img = safeImgUrl(it.media_url);
      const tags = Array.isArray(it.tags) ? it.tags : [];
      const busy = st.voting.has(id);

      let h = `<article class="oaw-feed-card" data-id="${esc(id)}" data-kind="${esc(kind)}">`;
      // Vote column
      h += '<div class="oaw-vote-col">';
      h += `<button type="button" class="oaw-vote-btn${myVote === 1 ? " on" : ""}" data-sact="feed-vote" data-id="${esc(id)}" data-kind="${esc(kind)}" data-dir="1" aria-label="Upvote"${busy ? " disabled" : ""}>▲</button>`;
      h += `<span class="oaw-vote-score">${votes}</span>`;
      if (kind === "post") {
        h += `<button type="button" class="oaw-vote-btn down${myVote === -1 ? " on" : ""}" data-sact="feed-vote" data-id="${esc(id)}" data-kind="${esc(kind)}" data-dir="-1" aria-label="Downvote"${busy ? " disabled" : ""}>▼</button>`;
      }
      h += "</div>";

      // Main content
      h += '<div class="oaw-feed-main">';
      h += '<div class="oaw-soc-meta">';
      h += avatar(authorLogin || authorName, 22);
      if (authorLogin) {
        h += `<button type="button" class="oaw-soc-handle" data-sact="open-profile" data-login="${esc(authorLogin)}">@${esc(authorLogin)}</button>`;
      } else {
        h += `<b>${esc(authorName)}</b>`;
      }
      if (it.project_slug) {
        h += `<button type="button" class="chip y" style="cursor:pointer" data-sact="open-space" data-slug="${esc(it.project_slug)}">s/${esc(it.project_slug)}</button>`;
      }
      if (it.channel_key) {
        h += `<span class="chip">#${esc(it.channel_key)}</span>`;
      }
      if (it.visibility === "followers") {
        h += '<span class="chip i">Followers</span>';
      }
      h += `<span class="oaw-soc-time">${esc(ago(it.created_at))}</span>`;
      h += "</div>";

      if (it.title) {
        if (kind === "thread") {
          h += `<a class="oaw-feed-title" href="/t/${encodeURIComponent(id)}" data-sact="open-thread" data-id="${esc(id)}">${esc(it.title)}</a>`;
        } else {
          h += `<div class="oaw-feed-title" style="cursor:default">${esc(it.title)}</div>`;
        }
      }
      if (it.body) {
        const fullBody = String(it.body);
        const isTruncated = fullBody.length > 650;
        const isExpanded = st.expanded.has(id);
        const shown = isTruncated && !isExpanded ? truncatePreview(fullBody, 650) : fullBody;
        h += `<div class="oaw-feed-body">${renderMd(shown)}</div>`;
        if (isTruncated) {
          h += '<div class="oaw-feed-more-row">';
          h += `<button type="button" class="oaw-feed-more" data-sact="feed-expand" data-id="${esc(id)}" aria-expanded="${isExpanded ? "true" : "false"}">${isExpanded ? "Show less" : "Show full post"}</button>`;
          if (kind === "thread") {
            h += `<a class="oaw-feed-more oaw-feed-more--open" href="/t/${encodeURIComponent(id)}" data-sact="open-thread" data-id="${esc(id)}">Open full post →</a>`;
          }
          h += "</div>";
        }
      }
      if (img) {
        h += `<img class="oaw-feed-media" src="${esc(img)}" alt="Attached media" loading="lazy">`;
      }
      if (link) {
        h += `<a class="oaw-feed-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">↗ ${esc(link)}</a>`;
      }
      if (tags.length) {
        h += '<div class="oaw-soc-bar">';
        for (const tg of tags.slice(0, 6)) {
          h += `<span class="chip">${esc(tg)}</span>`;
        }
        h += "</div>";
      }

      // Action bar
      h += '<div class="oaw-feed-acts">';
      if (kind === "thread") {
        h += `<a class="oaw-feed-act" href="/t/${encodeURIComponent(id)}" data-sact="open-thread" data-id="${esc(id)}">↗ Full post</a>`;
        h += `<button type="button" class="oaw-feed-act" data-sact="open-thread" data-id="${esc(id)}">💬 ${replies} ${replies === 1 ? "reply" : "replies"}</button>`;
      }
      if (it.project_slug) {
        h += `<button type="button" class="oaw-feed-act" data-sact="open-space" data-slug="${esc(it.project_slug)}">↳ ${esc(it.project_name || ("s/" + it.project_slug))}</button>`;
      }
      const sharePath =
        kind === "thread"
          ? `/t/${encodeURIComponent(id)}`
          : it.project_slug
            ? `/s/${encodeURIComponent(it.project_slug)}`
            : `/u/${encodeURIComponent(authorLogin || "")}`;
      h += `<button type="button" class="oaw-feed-act" data-sact="copy-link" data-url="${esc(originBase() + sharePath)}">⧉ Share</button>`;
      h += "</div>";
      h += "</div></article>";
      return h;
    }

    async function load() {
      const seq = ++st.seq;
      st.loading = true;
      st.error = "";
      render();
      try {
        const res = await apiFetch("GET", `/api/feed?sort=${encodeURIComponent(st.sort)}&limit=30`);
        if (!ctrl.active || seq !== st.seq) return;
        st.items = Array.isArray(res && res.items) ? res.items : [];
        st.loading = false;
        render();
      } catch (e) {
        if (!ctrl.active || seq !== st.seq) return;
        st.loading = false;
        st.error = (e && e.message) || "Could not load feed";
        render();
      }
    }

    on(ctrl, containerEl, "input", (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === "body") st.body = t.value;
      else if (t.name === "link_url") st.linkUrl = t.value;
    });

    on(ctrl, containerEl, "change", (e) => {
      const t = e.target;
      if (t && t.name === "visibility") st.visibility = t.value === "followers" ? "followers" : "public";
    });

    on(ctrl, containerEl, "submit", async (e) => {
      const form = e.target.closest('[data-sform="feed-post"]');
      if (!form) return;
      e.preventDefault();
      if (!requireSignIn("posting to the Cross-World Feed")) return;
      const body = String(st.body || "").trim();
      const linkUrl = String(st.linkUrl || "").trim();
      if (!body) {
        toast("Write something to post first");
        return;
      }
      if (linkUrl && !safeUrl(linkUrl)) {
        toast("Link must start with https:// or http://");
        return;
      }
      st.posting = true;
      render();
      try {
        const payload = { body, visibility: st.visibility };
        if (linkUrl) payload.link_url = linkUrl;
        await apiFetch("POST", "/api/feed/posts", payload);
        if (!ctrl.active) return;
        st.body = "";
        st.linkUrl = "";
        st.showLink = false;
        st.posting = false;
        toast("Posted to feed");
        load();
      } catch (err) {
        if (!ctrl.active) return;
        st.posting = false;
        render();
        errToast(err);
      }
    });

    on(ctrl, containerEl, "click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "feed-sort") {
        const next = btn.getAttribute("data-sort") || "hot";
        if (next === "following" && !getMe() && !requireSignIn("Following feed")) return;
        st.sort = next;
        load();
      } else if (act === "feed-refresh") {
        load();
      } else if (act === "feed-toggle-link") {
        st.showLink = !st.showLink;
        render();
      } else if (act === "open-profile") {
        const login = btn.getAttribute("data-login");
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "open-space") {
        const slug = btn.getAttribute("data-slug");
        if (slug && CTX.openSpace) CTX.openSpace(slug);
      } else if (act === "feed-expand") {
        const id = btn.getAttribute("data-id");
        if (id) {
          if (st.expanded.has(id)) st.expanded.delete(id);
          else st.expanded.add(id);
          render();
        }
      } else if (act === "open-thread") {
        if (btn.tagName === "A" && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) {
          return;
        }
        e.preventDefault();
        const id = btn.getAttribute("data-id");
        const item = st.items.find((x) => String(x.id) === String(id)) || { id };
        if (CTX.openThread) CTX.openThread(item);
      } else if (act === "copy-link") {
        copyText(btn.getAttribute("data-url") || "", "Share link copied");
      } else if (act === "feed-vote") {
        if (!requireSignIn("voting")) return;
        const id = btn.getAttribute("data-id");
        const kind = btn.getAttribute("data-kind");
        const clickDir = Number(btn.getAttribute("data-dir") || 1);
        const item = st.items.find((x) => String(x.id) === String(id));
        if (!item || st.voting.has(id)) return;
        const cur = Number(item.my_vote != null ? item.my_vote : item.voted ? 1 : 0);
        const nextDir = cur === clickDir ? 0 : clickDir;
        st.voting.add(id);
        render();
        try {
          let res;
          if (kind === "post") {
            res = await apiFetch("POST", `/api/feed/posts/${encodeURIComponent(id)}/vote`, { dir: nextDir });
          } else {
            res = await apiFetch("POST", `/api/threads/${encodeURIComponent(id)}/vote`, { dir: nextDir });
          }
          if (!ctrl.active) return;
          if (res && res.votes != null) item.votes = Number(res.votes);
          else if (res && res.vote_count != null) item.votes = Number(res.vote_count);
          else item.votes = Number(item.votes || 0) + (nextDir - cur);
          if (res && res.my_vote != null) item.my_vote = Number(res.my_vote);
          else if (res && res.voted != null) item.my_vote = res.voted ? 1 : 0;
          else item.my_vote = nextDir;
        } catch (err) {
          errToast(err);
        } finally {
          st.voting.delete(id);
          render();
        }
      }
    });

    load();
  }

  /* =====================================================================
   * 2. NESTED COMMENT TREE: mountCommentTree(threadId, containerEl)
   * ===================================================================== */
  function mountCommentTree(threadId, containerEl) {
    if (!containerEl || !threadId) return;
    const ctrl = claimContainer(containerEl);
    const st = {
      sort: "best",
      loading: true,
      error: "",
      comments: [],
      collapsed: new Set(),
      replyTo: null,
      replyDraft: "",
      topDraft: "",
      submitting: false,
      voting: new Set(),
      seq: 0,
    };

    function countNodes(list) {
      let n = 0;
      for (const c of list || []) {
        n += 1 + countNodes(c.children);
      }
      return n;
    }

    function findNode(list, id) {
      for (const c of list || []) {
        if (String(c.id) === String(id)) return c;
        const hit = findNode(c.children, id);
        if (hit) return hit;
      }
      return null;
    }

    function renderNode(c, depth) {
      const id = String(c.id || "");
      const authorLogin = loginOf(c.author);
      const authorName = nameOf(c.author) || authorLogin || "member";
      const score = Number(c.vote_score != null ? c.vote_score : c.votes || 0);
      const myVote = Number(c.my_vote || 0);
      const children = Array.isArray(c.children) ? c.children : [];
      const childTotal = countNodes(children);
      const isCollapsed = st.collapsed.has(id);
      const isReplying = st.replyTo === id;
      const busy = st.voting.has(id);

      let h = `<div class="oaw-cnode" id="c-${esc(id)}" data-cid="${esc(id)}">`;
      h += '<div class="oaw-cnode-row">';
      h += `<div class="oaw-cnode-rail" data-sact="c-toggle" data-cid="${esc(id)}" title="${isCollapsed ? "Expand thread" : "Collapse thread"}"><div class="oaw-cnode-line"></div></div>`;
      h += '<div class="oaw-cnode-card">';
      h += '<div class="oaw-cnode-meta">';
      h += `<button type="button" class="oaw-cnode-toggle" data-sact="c-toggle" data-cid="${esc(id)}" aria-expanded="${isCollapsed ? "false" : "true"}">${isCollapsed ? `[+ ${childTotal + 1}]` : "[−]"}</button>`;
      h += avatar(authorLogin || authorName, 20);
      if (authorLogin) {
        h += `<button type="button" class="oaw-soc-handle" data-sact="open-profile" data-login="${esc(authorLogin)}">@${esc(authorLogin)}</button>`;
      } else {
        h += `<b>${esc(authorName)}</b>`;
      }
      h += `<span class="oaw-soc-time">${esc(ago(c.created_at))}</span>`;
      if (isCollapsed) {
        h += `<span class="oaw-soc-time">· collapsed (${childTotal} ${childTotal === 1 ? "reply" : "replies"})</span>`;
      }
      h += "</div>";

      if (!isCollapsed) {
        h += `<div class="oaw-cnode-body">${renderMd(c.body || "")}</div>`;
        h += '<div class="oaw-cnode-acts">';
        h += `<button type="button" class="oaw-cvote-btn${myVote === 1 ? " on" : ""}" data-sact="c-vote" data-cid="${esc(id)}" data-dir="1" aria-label="Upvote comment"${busy ? " disabled" : ""}>▲</button>`;
        h += `<span class="oaw-vote-score">${score}</span>`;
        h += `<button type="button" class="oaw-cvote-btn down${myVote === -1 ? " on" : ""}" data-sact="c-vote" data-cid="${esc(id)}" data-dir="-1" aria-label="Downvote comment"${busy ? " disabled" : ""}>▼</button>`;
        h += `<button type="button" class="oaw-feed-act" data-sact="c-reply-open" data-cid="${esc(id)}">↩ Reply</button>`;
        h += `<button type="button" class="oaw-feed-act" data-sact="copy-link" data-url="${esc(originBase() + "/t/" + encodeURIComponent(threadId) + "#c-" + encodeURIComponent(id))}">⧉ Link</button>`;
        h += "</div>";

        if (isReplying) {
          h += `<form class="oaw-cnode-replybox" data-sform="c-reply" data-parent="${esc(id)}">`;
          h += `<textarea class="oaw-soc-textarea" name="reply_body" rows="2" placeholder="Reply to @${esc(authorLogin || authorName)}…">${esc(st.replyDraft)}</textarea>`;
          h += '<div class="oaw-soc-bar">';
          h += '<span class="sp"></span>';
          h += `<button type="button" class="btn sm" data-sact="c-reply-cancel">Cancel</button>`;
          h += `<button type="submit" class="btn sm primary"${st.submitting ? " disabled" : ""}>${st.submitting ? "Sending…" : "Reply"}</button>`;
          h += "</div></form>";
        }

        if (children.length) {
          const cap = depth >= 5 ? " deep-cap" : "";
          h += `<div class="oaw-cnode-children${cap}">`;
          for (const ch of children) {
            h += renderNode(ch, depth + 1);
          }
          h += "</div>";
        }
      }
      h += "</div></div></div>";
      return h;
    }

    function render() {
      if (!ctrl.active) return;
      const total = countNodes(st.comments);
      const sorts = [
        ["best", "Best"],
        ["top", "Top"],
        ["new", "New"],
      ];
      let html = '<div class="oaw-ctree-wrap">';
      html += '<div class="oaw-ctree-head">';
      html += `<span class="oaw-soc-label">${total} ${total === 1 ? "Comment" : "Comments"}</span>`;
      html += '<div class="oaw-soc-bar">';
      html += '<div class="oaw-soc-tabs" role="tablist" aria-label="Comment sort">';
      for (const [k, label] of sorts) {
        const active = st.sort === k;
        html += `<button type="button" class="oaw-soc-tab${active ? " on" : ""}" data-sact="c-sort" data-sort="${esc(k)}" aria-pressed="${active ? "true" : "false"}">${esc(label)}</button>`;
      }
      html += "</div>";
      html += '<button type="button" class="btn sm" data-sact="c-refresh" title="Refresh comments">↻</button>';
      html += "</div></div>";

      // Top-level comment composer
      html += '<form class="oaw-ctree-composer" data-sform="c-top">';
      html += `<textarea class="oaw-soc-textarea" name="top_body" rows="2" placeholder="Add a comment to this discussion…">${esc(st.topDraft)}</textarea>`;
      html += '<div class="oaw-soc-bar"><span class="sp"></span>';
      html += `<button type="submit" class="btn sm primary"${st.submitting ? " disabled" : ""}>${st.submitting ? "Posting…" : "Comment"}</button>`;
      html += "</div></form>";

      if (st.error) {
        html += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        html += '<div class="oaw-soc-empty">Loading comments…</div>';
      } else if (!st.comments.length) {
        html += '<div class="oaw-soc-empty">No comments yet. Start the discussion above.</div>';
      } else {
        html += '<div class="oaw-ctree-list">';
        for (const c of st.comments) {
          html += renderNode(c, 0);
        }
        html += "</div>";
      }
      html += "</div>";
      containerEl.innerHTML = html;
    }

    async function load() {
      const seq = ++st.seq;
      st.loading = true;
      st.error = "";
      render();
      try {
        const res = await apiFetch(
          "GET",
          `/api/threads/${encodeURIComponent(threadId)}/comments?sort=${encodeURIComponent(st.sort)}`
        );
        if (!ctrl.active || seq !== st.seq) return;
        st.comments = Array.isArray(res && res.comments) ? res.comments : [];
        st.loading = false;
        render();
      } catch (e) {
        if (!ctrl.active || seq !== st.seq) return;
        st.loading = false;
        st.error = (e && e.message) || "Could not load comments";
        render();
      }
    }

    on(ctrl, containerEl, "input", (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === "top_body") st.topDraft = t.value;
      else if (t.name === "reply_body") st.replyDraft = t.value;
    });

    on(ctrl, containerEl, "submit", async (e) => {
      const form = e.target.closest("[data-sform]");
      if (!form) return;
      e.preventDefault();
      if (!requireSignIn("commenting")) return;
      const ftype = form.getAttribute("data-sform");
      const isReply = ftype === "c-reply";
      const body = String(isReply ? st.replyDraft : st.topDraft).trim();
      const parentId = isReply ? form.getAttribute("data-parent") : null;
      if (!body) {
        toast("Write a comment first");
        return;
      }
      st.submitting = true;
      render();
      try {
        const payload = { body };
        if (parentId) payload.parent_id = parentId;
        await apiFetch("POST", `/api/threads/${encodeURIComponent(threadId)}/comments`, payload);
        if (!ctrl.active) return;
        if (isReply) {
          st.replyDraft = "";
          st.replyTo = null;
          if (parentId) st.collapsed.delete(parentId);
        } else {
          st.topDraft = "";
        }
        st.submitting = false;
        toast("Comment posted");
        load();
      } catch (err) {
        if (!ctrl.active) return;
        st.submitting = false;
        render();
        errToast(err);
      }
    });

    on(ctrl, containerEl, "click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "c-sort") {
        st.sort = btn.getAttribute("data-sort") || "best";
        load();
      } else if (act === "c-refresh") {
        load();
      } else if (act === "c-toggle") {
        const cid = btn.getAttribute("data-cid");
        if (st.collapsed.has(cid)) st.collapsed.delete(cid);
        else st.collapsed.add(cid);
        render();
      } else if (act === "c-reply-open") {
        if (!requireSignIn("replying")) return;
        const cid = btn.getAttribute("data-cid");
        st.replyTo = st.replyTo === cid ? null : cid;
        st.replyDraft = "";
        render();
        const ta = containerEl.querySelector('textarea[name="reply_body"]');
        if (ta) ta.focus();
      } else if (act === "c-reply-cancel") {
        st.replyTo = null;
        st.replyDraft = "";
        render();
      } else if (act === "open-profile") {
        const login = btn.getAttribute("data-login");
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "copy-link") {
        copyText(btn.getAttribute("data-url") || "", "Comment link copied");
      } else if (act === "c-vote") {
        if (!requireSignIn("voting on comments")) return;
        const cid = btn.getAttribute("data-cid");
        const clickDir = Number(btn.getAttribute("data-dir") || 1);
        const node = findNode(st.comments, cid);
        if (!node || st.voting.has(cid)) return;
        const cur = Number(node.my_vote || 0);
        const nextDir = cur === clickDir ? 0 : clickDir;
        st.voting.add(cid);
        render();
        try {
          const res = await apiFetch("POST", `/api/comments/${encodeURIComponent(cid)}/vote`, { dir: nextDir });
          if (!ctrl.active) return;
          if (res && res.vote_score != null) node.vote_score = Number(res.vote_score);
          else if (res && res.votes != null) node.vote_score = Number(res.votes);
          else node.vote_score = Number(node.vote_score || 0) + (nextDir - cur);
          node.my_vote = res && res.my_vote != null ? Number(res.my_vote) : nextDir;
        } catch (err) {
          errToast(err);
        } finally {
          st.voting.delete(cid);
          render();
        }
      }
    });

    load();
  }

  /* =====================================================================
   * 3. NOTIFICATIONS INBOX: refreshUnreadBadge + openNotificationsModal
   * ===================================================================== */
  async function refreshUnreadBadge(badgeEl) {
    if (badgeEl) badgeEls.add(badgeEl);
    if (!getMe()) {
      updateAllBadges(0);
      return 0;
    }
    try {
      const res = await apiFetch("GET", "/api/notifications");
      const list = Array.isArray(res && res.notifications) ? res.notifications : [];
      const count =
        res && res.unread_count != null
          ? Number(res.unread_count)
          : list.filter((n) => !n.read_at).length;
      updateAllBadges(count);
      return count;
    } catch (_) {
      return 0;
    }
  }

  function navigateNotification(n) {
    const kind = String(n.kind || "").toLowerCase();
    const target = String(n.target_url || "").trim();
    const actor = String(n.actor_login || "").trim();
    if (kind === "dm" || target.startsWith("/dms")) {
      openDmsModal(actor || undefined);
      return;
    }
    closeModal();
    let m;
    if ((m = /^\/u\/([^/?#]+)/i.exec(target))) {
      if (CTX.openProfile) CTX.openProfile(decodeURIComponent(m[1]));
      return;
    }
    if ((m = /^\/t\/([^/?#]+)/i.exec(target))) {
      if (CTX.openThread) CTX.openThread({ id: decodeURIComponent(m[1]) });
      return;
    }
    if ((m = /^\/s\/([^/?#]+)/i.exec(target))) {
      if (CTX.openSpace) CTX.openSpace(decodeURIComponent(m[1]));
      return;
    }
    const clean = safeUrl(target);
    if (clean && /^https?:\/\//i.test(clean)) {
      global.open(clean, "_blank", "noopener,noreferrer");
      return;
    }
    if (actor && CTX.openProfile) {
      CTX.openProfile(actor);
    }
  }

  function openNotificationsModal() {
    if (!requireSignIn("notifications")) return;
    let alive = true;
    const box = openModalShell({
      wide: false,
      onClose: () => { alive = false; },
    });
    const st = { loading: true, error: "", unread: 0, notifications: [], marking: false };

    function render() {
      if (!alive) return;
      let h = '<div class="oaw-soc-modal-head">';
      h += `<h3>Notifications ${st.unread > 0 ? `<span class="chip y">${st.unread} unread</span>` : ""}</h3>`;
      if (st.unread > 0) {
        h += `<button type="button" class="btn sm" data-sact="n-read-all"${st.marking ? " disabled" : ""}>Mark all read</button>`;
      }
      h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += '<div class="oaw-soc-modal-body">';
      if (st.error) {
        h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        h += '<div class="oaw-soc-empty">Loading notifications…</div>';
      } else if (!st.notifications.length) {
        h += '<div class="oaw-soc-empty">All caught up — no notifications yet.</div>';
      } else {
        h += '<div class="oaw-notif-list">';
        for (const n of st.notifications) {
          const unread = !n.read_at;
          h += `<button type="button" class="oaw-notif-item${unread ? " unread" : ""}" data-sact="n-open" data-nid="${esc(n.id)}">`;
          h += '<span class="oaw-notif-dot" aria-hidden="true"></span>';
          h += avatar(n.actor_login || "openaw", 30);
          h += '<div style="min-width:0">';
          h += '<div class="oaw-soc-meta">';
          if (n.kind) h += `<span class="chip">${esc(n.kind)}</span>`;
          if (n.actor_login) h += `<span class="mono" style="font-size:11.5px">@${esc(n.actor_login)}</span>`;
          h += `<span class="oaw-soc-time" style="margin-left:auto">${esc(ago(n.created_at))}</span>`;
          h += "</div>";
          h += `<div class="oaw-notif-title">${esc(n.title || "Notification")}</div>`;
          if (n.body) h += `<div class="oaw-notif-body">${esc(n.body)}</div>`;
          h += "</div></button>";
        }
        h += "</div>";
      }
      h += "</div>";
      box.innerHTML = h;
    }

    async function load() {
      st.loading = true;
      st.error = "";
      render();
      try {
        const res = await apiFetch("GET", "/api/notifications");
        if (!alive) return;
        st.notifications = Array.isArray(res && res.notifications) ? res.notifications : [];
        st.unread =
          res && res.unread_count != null
            ? Number(res.unread_count)
            : st.notifications.filter((x) => !x.read_at).length;
        updateAllBadges(st.unread);
        st.loading = false;
        render();
      } catch (e) {
        if (!alive) return;
        st.loading = false;
        st.error = (e && e.message) || "Failed to load notifications";
        render();
      }
    }

    box.onclick = async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") {
        closeModal();
      } else if (act === "n-read-all") {
        st.marking = true;
        render();
        try {
          await apiFetch("POST", "/api/notifications/read", { all: true });
          if (!alive) return;
          const now = new Date().toISOString();
          st.notifications.forEach((n) => { if (!n.read_at) n.read_at = now; });
          st.unread = 0;
          updateAllBadges(0);
          toast("All notifications marked read");
        } catch (err) {
          errToast(err);
        } finally {
          st.marking = false;
          render();
        }
      } else if (act === "n-open") {
        const nid = btn.getAttribute("data-nid");
        const n = st.notifications.find((x) => String(x.id) === String(nid));
        if (!n) return;
        if (!n.read_at) {
          n.read_at = new Date().toISOString();
          st.unread = Math.max(0, st.unread - 1);
          updateAllBadges(st.unread);
          apiFetch("POST", "/api/notifications/read", { ids: [n.id] }).catch(() => {});
        }
        navigateNotification(n);
      }
    };

    load();
  }

  /* =====================================================================
   * 4. DIRECT MESSAGES: full-page Messenger + modal fallback
   * ===================================================================== */
  function linkifyDmBody(raw) {
    const escaped = esc(String(raw == null ? "" : raw));
    return escaped.replace(/(https?:\/\/[^\s<>"']+)/g, (m) => {
      const clean = m.replace(/[),.;:!?]+$/, "");
      const trail = m.slice(clean.length);
      return `<a href="${clean}" target="_blank" rel="noopener noreferrer" class="oaw-msgr-link">${clean}</a>${trail}`;
    });
  }

  function isGroupConv(c) {
    return Boolean(c && (c.is_group || c.isGroup || (Array.isArray(c.members) && c.members.length > 2)));
  }

  function convMembersList(c) {
    return Array.isArray(c && c.members) ? c.members : [];
  }

  function convTitleOf(c) {
    if (!c) return "Conversation";
    if (isGroupConv(c)) {
      const explicit = String(c.title || "").trim();
      if (explicit) return explicit;
      const mems = convMembersList(c).map((m) => "@" + cleanHandle(m.login || "")).filter((x) => x.length > 1);
      return mems.length ? mems.slice(0, 3).join(", ") : "Group Chat";
    }
    return nameOf(c.peer) || loginOf(c.peer) || String(c.peer_login || "user");
  }

  function groupAvatarHtml(size) {
    const px = Number(size) || 32;
    const ic = Math.max(13, Math.round(px * 0.52));
    return `<span class="oaw-group-av" style="width:${px}px;height:${px}px" aria-hidden="true"><svg width="${ic}" height="${ic}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>`;
  }

  function roomCamSvg(size) {
    const px = Number(size) || 14;
    return `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>`;
  }

  let _activeMessengerCleanup = null;

  function mountMessengerView(mountEl, opts) {
    if (!mountEl) return () => {};
    if (typeof _activeMessengerCleanup === "function") {
      try { _activeMessengerCleanup(); } catch (_) {}
      _activeMessengerCleanup = null;
    }
    const cfg = opts || {};
    const me = getMe();
    if (!me) {
      mountEl.innerHTML =
        '<div class="oaw-msgr-shell"><div class="oaw-msgr-empty-gate">' +
          '<h2>✉ openAW Messenger</h2>' +
          '<p>Sign in with your free openAW / Aionyn account to message collaborators and teammates directly.</p>' +
          '<button type="button" class="btn primary" data-mact="signin">Sign in to open Messenger</button>' +
        '</div></div>';
      const btn = mountEl.querySelector('[data-mact="signin"]');
      if (btn) btn.onclick = () => { if (cfg.onSignIn) cfg.onSignIn(); else requireSignIn("direct messages"); };
      return () => {};
    }

    let alive = true;
    let msgPollTimer = null;
    let listPollTimer = null;
    const myLogin = String(me.login || "").toLowerCase();
    const myId = String(me.id || "");
    const initialOnline = Array.isArray(cfg.onlineLogins)
      ? cfg.onlineLogins.map((x) => cleanHandle(x).toLowerCase()).filter((x) => x && x !== myLogin)
      : [];
    const onlineSet = new Set(initialOnline);

    const st = {
      conversations: [],
      loadingList: true,
      activeId: null,
      railTab: cfg.initialTab || "chats",
      activeRoom: cfg.initialRoom && cfg.initialRoom.slug
        ? {
            slug: String(cfg.initialRoom.slug).toLowerCase(),
            name: String(cfg.initialRoom.name || cfg.initialRoom.slug),
            roomId: String(cfg.initialRoom.roomId || ""),
            startWizard: Boolean(cfg.initialRoom.startWizard),
          }
        : null,
      messages: [],
      loadingMsgs: false,
      query: "",
      draft: "",
      starting: false,
      sending: false,
      error: "",
      spaceMembers: [],
      profiles: [],
      profilesLoaded: false,
      rooms: [],
      meetings: [],
      workspaces: Array.isArray(cfg.workspaces) ? cfg.workspaces : [],
      groupOpen: false,
      groupTitle: "Team Chat",
      groupSelected: new Set(),
      groupCustomInput: "",
      groupCreating: false,
      unreadIds: new Set(),
      hasNewBelow: false,
      lastRenderedMsgKey: "",
    };

    const cleanup = () => {
      alive = false;
      if (msgPollTimer) { clearInterval(msgPollTimer); msgPollTimer = null; }
      if (listPollTimer) { clearInterval(listPollTimer); listPollTimer = null; }
      document.removeEventListener("visibilitychange", onVisibility);
      global.removeEventListener("openaw:rooms-changed", onRoomsChanged);
    };
    _activeMessengerCleanup = cleanup;

    function isConnected() {
      if (!alive || !mountEl || !mountEl.isConnected) {
        cleanup();
        return false;
      }
      return true;
    }

    function activeConv() {
      return st.conversations.find((c) => String(c.id) === String(st.activeId)) || null;
    }

    function buildQuickPeople() {
      const seen = new Set();
      const people = [];
      for (const l of onlineSet) {
        if (!l || l === myLogin || seen.has(l)) continue;
        seen.add(l);
        people.push({ login: l, name: l, online: true });
      }
      for (const m of st.spaceMembers) {
        const l = cleanHandle(m.login || "").toLowerCase();
        if (!l || l === myLogin || seen.has(l)) continue;
        seen.add(l);
        people.push({ login: l, name: m.name || l, online: onlineSet.has(l), role: m.role || "" });
      }
      for (const c of st.conversations) {
        if (!isGroupConv(c)) {
          const l = cleanHandle(loginOf(c.peer) || c.peer_login || "").toLowerCase();
          if (l && l !== myLogin && !seen.has(l)) {
            seen.add(l);
            people.push({ login: l, name: nameOf(c.peer) || l, online: onlineSet.has(l) });
          }
        }
      }
      for (const pr of st.profiles) {
        const l = cleanHandle(pr.login || "").toLowerCase();
        if (!l || l === myLogin || seen.has(l)) continue;
        seen.add(l);
        people.push({ login: l, name: pr.name || l, online: onlineSet.has(l) });
      }
      const q = st.query.trim().replace(/^@+/, "").toLowerCase();
      if (q) {
        return people.filter((p) => p.login.includes(q) || String(p.name || "").toLowerCase().includes(q));
      }
      return people.slice(0, 18);
    }

    function renderGroupCreatorHtml() {
      if (!st.groupOpen) return "";
      const candidates = buildQuickPeople();
      const pickedArr = Array.from(st.groupSelected);
      let h = '<div class="oaw-group-creator">';
      h += '<div class="oaw-group-creator-head"><span>New Group Chat</span><button type="button" class="oaw-dock-ibtn" data-mact="group-close" title="Close" style="width:22px;height:22px">✕</button></div>';
      h += `<input type="text" class="oaw-soc-input" name="msgr_group_title" value="${esc(st.groupTitle)}" placeholder="Group name (e.g. Team Chat)" autocomplete="off" style="padding:6px 9px;font-size:12px">`;
      h += '<div class="oaw-group-add-row">';
      h += `<input type="text" class="oaw-soc-input" name="msgr_group_add" value="${esc(st.groupCustomInput)}" placeholder="Add @login…" autocomplete="off">`;
      h += '<button type="button" class="btn sm" data-mact="group-add-login">Add</button>';
      h += "</div>";
      const chipSet = new Set(pickedArr);
      for (const p of candidates) chipSet.add(p.login);
      const chipList = Array.from(chipSet).slice(0, 20);
      if (chipList.length) {
        h += '<div class="oaw-group-chips">';
        for (const l of chipList) {
          const on = st.groupSelected.has(l);
          h += `<button type="button" class="oaw-group-chip${on ? " is-picked" : ""}" data-mact="group-pick" data-login="${esc(l)}">${on ? "✓ " : "+ "}@${esc(l)}</button>`;
        }
        h += "</div>";
      }
      h += '<div class="oaw-group-foot">';
      h += `<span class="oaw-group-creator-sub">${pickedArr.length >= 2 ? `${pickedArr.length} teammates selected` : `Pick ${2 - pickedArr.length} more teammate${pickedArr.length === 1 ? "" : "s"}`}</span>`;
      h += `<button type="button" class="btn sm primary" data-mact="group-create"${pickedArr.length < 2 || st.groupCreating ? " disabled" : ""}>${st.groupCreating ? "Creating…" : "Create Group"}</button>`;
      h += "</div></div>";
      return h;
    }

    function renderCompanyRoomsHtml() {
      const activeRooms = Array.isArray(st.rooms) ? st.rooms : [];
      const wsList = Array.isArray(st.workspaces) ? st.workspaces : [];
      const seenSlugs = new Set();
      const rows = [];
      for (const r of activeRooms) {
        const slug = String(r.project_slug || r.workspace_slug || r.slug || "").toLowerCase();
        if (!slug) continue;
        seenSlugs.add(slug);
        const wsName = String(r.project_name || r.workspace_name || slug);
        const title = String(r.title || r.name || (wsName + " Room"));
        const cnt = Number(r.active_participants || r.participant_count || r.active_count || (Array.isArray(r.participants) ? r.participants.length : 0) || 0);
        rows.push({ slug, roomId: r.id || "", title, sub: `s/${slug}` + (cnt > 0 ? ` · ${cnt} live` : " · Live Room"), live: true });
      }
      for (const w of wsList) {
        const slug = String(w.slug || "").toLowerCase();
        if (!slug || seenSlugs.has(slug)) continue;
        seenSlugs.add(slug);
        rows.push({ slug, roomId: "", title: String(w.name || slug), sub: `s/${slug} · Webcam, 3D & Whiteboard`, live: false });
      }
      if (!rows.length && !st.meetings.length) return "";
      let h = "";
      if (rows.length) {
        h += '<div class="oaw-msgr-section">';
        h += '<div class="oaw-msgr-sec-lbl">Company Rooms · In Messenger</div>';
        h += '<div class="oaw-room-list">';
        for (const rm of rows.slice(0, 6)) {
          const isCurRoom = Boolean(st.activeRoom && st.activeRoom.slug === rm.slug && (!rm.roomId || !st.activeRoom.roomId || st.activeRoom.roomId === rm.roomId));
          h += '<div class="oaw-room-item">';
          h += `<button type="button" class="oaw-room-row${isCurRoom ? " is-on" : ""}" data-mact="open-room" data-slug="${esc(rm.slug)}" data-name="${esc(rm.title)}" data-rid="${esc(rm.roomId)}">`;
          h += `<span class="oaw-room-ic">${roomCamSvg(14)}</span>`;
          h += `<span class="oaw-room-meta"><b>${esc(rm.title)}</b><span>${rm.live ? '<span class="oaw-msgr-dot" style="margin-right:4px;vertical-align:middle"></span>' : ""}${esc(rm.sub)}</span></span>`;
          h += `<span class="oaw-room-cta">${isCurRoom ? "Live" : (rm.live ? "Join" : "Open")}</span>`;
          h += "</button>";
          if (rm.live && rm.roomId) {
            h += `<button type="button" class="oaw-room-close" data-mact="close-room" data-slug="${esc(rm.slug)}" data-rid="${esc(rm.roomId)}" data-name="${esc(rm.title)}" title="End &amp; close ${esc(rm.title)}" aria-label="End and close ${esc(rm.title)}">×</button>`;
          }
          h += "</div>";
        }
        h += "</div></div>";
      }
      if (st.meetings.length) {
        h += '<div class="oaw-msgr-section">';
        h += '<div class="oaw-msgr-sec-lbl">Upcoming Meetings</div>';
        h += '<div class="oaw-room-list">';
        for (const ev of st.meetings.slice(0, 4)) {
          const evSlug = String(ev.project_slug || cfg.spaceSlug || (st.workspaces[0] && st.workspaces[0].slug) || "openaw").toLowerCase();
          const dt = formatEventDateParts(ev.starts_at);
          h += '<div class="oaw-meet-row">';
          h += `<button type="button" class="oaw-room-row" style="flex:1;min-width:0" data-mact="open-room" data-slug="${esc(evSlug)}" data-name="${esc(ev.title || evSlug)}" data-rid="">`;
          h += `<span class="oaw-room-ic">${toolSvg('<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>')}</span>`;
          h += `<span class="oaw-room-meta"><b>${esc(ev.title || "Scheduled Meeting")}</b><span>${esc((dt.mon ? dt.mon + " " + dt.day + " · " + dt.time : "Scheduled") + " · s/" + evSlug)}</span></span>`;
          h += '<span class="oaw-room-cta">Join</span>';
          h += "</button>";
          if (ev.id) h += `<a class="oaw-meet-ics" href="/api/events/${encodeURIComponent(ev.id)}/ics" download title="Download .ics invite">.ics</a>`;
          h += "</div>";
        }
        h += "</div></div>";
      }
      return h;
    }

    function renderRailHtml() {
      const q = st.query.trim().replace(/^@+/, "").toLowerCase();
      if (st.railTab === "people") {
        const rows = (st.profiles || []).filter((pr) => {
          const l = String(pr.login || "").toLowerCase();
          if (!l || l === myLogin) return false;
          if (!q) return true;
          const hay = `${l} ${pr.name || ""} ${pr.headline || ""} ${(Array.isArray(pr.skills) ? pr.skills.join(" ") : "")}`.toLowerCase();
          return hay.includes(q);
        });
        let hp = '<div class="oaw-msgr-sec-lbl" style="padding:10px 12px 4px">People &amp; Skills Directory' + (rows.length ? ` (${rows.length})` : "") + "</div>";
        hp += '<div class="oaw-msgr-list">';
        if (!st.profilesLoaded) {
          hp += '<div class="oaw-soc-empty">Loading people &amp; skills…</div>';
        } else if (!rows.length) {
          hp += '<div class="oaw-soc-empty">No matching people. Try another name, @handle, or skill.</div>';
        } else {
          for (const pr of rows.slice(0, 80)) {
            const pl = cleanHandle(pr.login || "");
            const rawName = String(pr.name || "").trim();
            const normName = rawName.replace(/^@+/, "");
            const showDistinctName = Boolean(normName && normName.toLowerCase() !== pl.toLowerCase());
            const isOnline = onlineSet.has(pl.toLowerCase());
            const sub = (pr.headline && String(pr.headline).trim())
              || (Array.isArray(pr.skills) && pr.skills.length ? pr.skills.slice(0, 3).join(" · ") : "openAW member");
            hp += '<div class="oaw-person-row" style="padding:8px 10px">';
            hp += `<button type="button" class="oaw-msgr-av-wrap" style="border:0;background:transparent;padding:0;cursor:pointer" data-mact="profile" data-login="${esc(pl)}" title="View @${esc(pl)}'s profile">${avatar(pl, 32)}${isOnline ? '<span class="oaw-msgr-av-dot"></span>' : ""}</button>`;
            hp += '<div class="oaw-person-meta">';
            hp += `<button type="button" class="oaw-person-name" style="border:0;background:transparent;padding:0;text-align:left;cursor:pointer;color:var(--ink)" data-mact="profile" data-login="${esc(pl)}">` +
              (showDistinctName ? `${esc(rawName)} <span class="oaw-person-handle">@${esc(pl)}</span>` : `@${esc(pl)}`) + "</button>";
            hp += `<span class="oaw-person-sub">${esc(sub)}</span>`;
            hp += "</div>";
            hp += `<button type="button" class="oaw-person-dm" data-mact="quick-dm" data-login="${esc(pl)}">DM</button>`;
            hp += "</div>";
          }
        }
        hp += "</div>";
        return hp;
      }
      if (st.railTab === "rooms") {
        let hr = renderCompanyRoomsHtml();
        if (!hr) {
          hr = '<div class="oaw-soc-empty" style="padding:18px 12px">No live Company Rooms or scheduled meetings yet.<br><br><button type="button" class="btn sm primary" data-mact="new-meeting">+ Start or Schedule Room</button></div>';
        }
        return hr;
      }
      const filteredConvs = q
        ? st.conversations.filter((c) => {
            const title = convTitleOf(c).toLowerCase();
            const pl = (loginOf(c.peer) || String(c.peer_login || "")).toLowerCase();
            const memHay = convMembersList(c).map((m) => String(m.login || "") + " " + String(m.name || "")).join(" ").toLowerCase();
            const prev = String(typeof c.last_message === "string" ? c.last_message : (c.last_message && c.last_message.body) || "").toLowerCase();
            return title.includes(q) || pl.includes(q) || memHay.includes(q) || prev.includes(q);
          })
        : st.conversations;

      const people = buildQuickPeople();
      let h = renderGroupCreatorHtml();
      h += renderCompanyRoomsHtml();
      if (people.length) {
        const spaceLbl = cfg.spaceName ? `In ${cfg.spaceName}` : "Online & Team";
        h += '<div class="oaw-msgr-section">';
        h += `<div class="oaw-msgr-sec-lbl">${esc(spaceLbl)} · 1-click DM</div>`;
        h += '<div class="oaw-msgr-people">';
        for (const p of people.slice(0, 12)) {
          h += `<button type="button" class="oaw-msgr-person-chip${p.online ? " online" : ""}" data-mact="quick-dm" data-login="${esc(p.login)}" title="Direct message @${esc(p.login)}">`;
          h += `<span class="oaw-msgr-dot"></span><span>@${esc(p.login)}</span>`;
          h += "</button>";
        }
        h += "</div></div>";
      }

      h += '<div class="oaw-msgr-sec-lbl" style="padding:10px 12px 4px">Conversations' + (st.conversations.length ? ` (${st.conversations.length})` : "") + "</div>";
      h += '<div class="oaw-msgr-list">';
      if (st.loadingList) {
        h += '<div class="oaw-soc-empty">Loading conversations…</div>';
      } else if (!filteredConvs.length) {
        h += q
          ? `<div class="oaw-soc-empty">No existing chat matching “${esc(q)}”. Press <b>Start</b> above to message <b>@${esc(q)}</b>.</div>`
          : '<div class="oaw-soc-empty">No messages yet. Click a teammate above, start a <b>+ Group</b>, or type any @login.</div>';
      } else {
        for (const c of filteredConvs) {
          const grp = isGroupConv(c);
          const peerLogin = loginOf(c.peer) || String(c.peer_login || "user");
          const title = convTitleOf(c);
          const memCount = convMembersList(c).length || Number(c.member_count || 0);
          const isOn = String(c.id) === String(st.activeId);
          const isOnline = !grp && onlineSet.has(peerLogin.toLowerCase());
          const hasUnread = !isOn && st.unreadIds.has(String(c.id));
          const rawPrev =
            typeof c.last_message === "string"
              ? c.last_message
              : c.last_message && c.last_message.body
                ? c.last_message.body
                : "";
          const prevSender = (c.last_sender_login || (c.last_message && c.last_message.sender_login) || "").trim();
          const preview = rawPrev ? ((grp && prevSender ? "@" + prevSender + ": " : "") + rawPrev) : "";
          h += `<button type="button" class="oaw-dm-conv${isOn ? " on" : ""}${hasUnread ? " unread" : ""}" data-mact="select" data-cid="${esc(c.id)}">`;
          h += grp
            ? `<div class="oaw-msgr-av-wrap">${groupAvatarHtml(34)}</div>`
            : `<div class="oaw-msgr-av-wrap">${avatar(peerLogin, 34)}${isOnline ? '<span class="oaw-msgr-av-dot" title="Online"></span>' : ""}</div>`;
          h += '<div class="oaw-dm-conv-meta">';
          h += '<div class="oaw-dm-conv-top">';
          h += `<span class="oaw-dm-conv-name">${esc(title)}</span>`;
          if (grp && memCount > 0) h += `<span class="oaw-group-badge">${memCount}</span>`;
          h += `<span class="oaw-soc-time">${esc(ago(c.last_message_at || c.updated_at))}</span>`;
          h += "</div>";
          h += `<span class="oaw-dm-conv-prev">${esc(preview || (grp ? `${memCount || 2} members` : ("@" + peerLogin)))}</span>`;
          h += "</div>";
          if (hasUnread) h += '<span class="oaw-msgr-unread-dot" aria-label="New message"></span>';
          h += "</button>";
        }
      }
      h += "</div>";
      return h;
    }

    function renderStreamHtml(cur) {
      if (!cur) {
        return '<div class="oaw-soc-empty" style="margin:auto;max-width:360px">Pick a conversation on the left, create a <b>+ Group</b>, join a <b>Company Room</b>, or type a <b>@login</b> to start messaging.</div>';
      }
      const grp = isGroupConv(cur);
      const peerLogin = loginOf(cur.peer) || String(cur.peer_login || "user");
      if (st.error) return `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      if (st.loadingMsgs) return '<div class="oaw-soc-empty" style="margin:auto">Loading conversation…</div>';
      if (!st.messages.length) {
        return grp
          ? `<div class="oaw-soc-empty" style="margin:auto">Start of group chat <b>${esc(convTitleOf(cur))}</b>. Say hello to the team below!</div>`
          : `<div class="oaw-soc-empty" style="margin:auto">Start of your direct conversation with <b>@${esc(peerLogin)}</b>. Say hello below!</div>`;
      }
      let h = "";
      let prevSender = "";
      let prevTs = 0;
      for (const m of st.messages) {
        const senderLogin = String(m.sender_login || loginOf(m.sender) || "").toLowerCase();
        const senderName = String(m.sender_name || nameOf(m.sender) || senderLogin || "user");
        const isMine =
          !!m.is_me ||
          !!m.is_mine ||
          (myId && String(m.sender_id || "") === myId) ||
          (myLogin && senderLogin === myLogin);
        const ts = Date.parse(m.created_at || "") || 0;
        const grouped = !grp && prevSender === senderLogin && prevTs > 0 && ts > 0 && (ts - prevTs) < 240000;
        prevSender = senderLogin;
        prevTs = ts;
        const authorLbl = isMine ? "You" : (grp && senderLogin ? "@" + senderLogin : senderName);
        h += `<div class="oaw-msgr-msg${isMine ? " mine" : ""}${grouped ? " grouped" : ""}">`;
        if (!grouped) {
          h += '<div class="oaw-msgr-msg-head">';
          h += `<span class="oaw-msgr-msg-author">${esc(authorLbl)}</span>`;
          h += `<span class="oaw-soc-time">${esc(ago(m.created_at))}</span>`;
          h += "</div>";
        }
        h += `<div class="oaw-dm-msg-body">${linkifyDmBody(m.body || "")}</div>`;
        h += "</div>";
      }
      return h;
    }

    function renderThreadHeadHtml(cur) {
      if (!cur) return "";
      if (isGroupConv(cur)) {
        const mems = convMembersList(cur);
        const memCount = mems.length || Number(cur.member_count || 0);
        const memPreview = mems.map((m) => "@" + cleanHandle(m.login || "")).filter((x) => x.length > 1).join(", ");
        return (
          '<button type="button" class="btn sm oaw-dm-back" data-mact="back">←</button>' +
          `<div class="oaw-msgr-av-wrap">${groupAvatarHtml(32)}</div>` +
          `<div class="oaw-msgr-peer-meta"><b>${esc(convTitleOf(cur))}</b><div class="oaw-msgr-peer-sub"><span class="oaw-group-badge">${memCount || 2} members</span>${memPreview ? `<span class="oaw-soc-time" style="overflow:hidden;text-overflow:ellipsis">${esc(memPreview)}</span>` : ""}</div></div>`
        );
      }
      const peerLogin = loginOf(cur.peer) || String(cur.peer_login || "user");
      const peerName = nameOf(cur.peer) || peerLogin;
      const isOnline = onlineSet.has(peerLogin.toLowerCase());
      return (
        '<button type="button" class="btn sm oaw-dm-back" data-mact="back">←</button>' +
        `<div class="oaw-msgr-av-wrap">${avatar(peerLogin, 32)}${isOnline ? '<span class="oaw-msgr-av-dot"></span>' : ""}</div>` +
        `<div class="oaw-msgr-peer-meta"><b>${esc(peerName)}</b><div class="oaw-msgr-peer-sub"><button type="button" class="oaw-soc-handle" data-mact="profile" data-login="${esc(peerLogin)}">@${esc(peerLogin)}</button>${isOnline ? '<span class="chip g" style="font-size:10px;padding:0 6px">online</span>' : ""}</div></div>` +
        `<button type="button" class="btn sm" data-mact="profile" data-login="${esc(peerLogin)}" style="flex:none">Profile</button>`
      );
    }

    function patchRailOnly() {
      const railBody = mountEl.querySelector("#oawMsgrRailBody");
      if (railBody) railBody.innerHTML = renderRailHtml();
    }

    function patchStreamOnly(forceScrollBottom) {
      const cur = activeConv();
      const stream = mountEl.querySelector("#oawMsgrStream");
      if (!stream) return;
      const nearBottom = (stream.scrollHeight - stream.scrollTop - stream.clientHeight) < 88;
      stream.innerHTML = renderStreamHtml(cur);
      if (forceScrollBottom || nearBottom) {
        stream.scrollTop = stream.scrollHeight;
        st.hasNewBelow = false;
      } else {
        st.hasNewBelow = true;
      }
      const jump = mountEl.querySelector("#oawMsgrJump");
      if (jump) jump.hidden = !st.hasNewBelow;
    }

    function renderFull(optsRender) {
      if (!isConnected()) return;
      const cur = activeConv();
      const peerLogin = cur ? (loginOf(cur.peer) || String(cur.peer_login || "user")) : "";
      const backLabel = cfg.spaceName ? `← ${cfg.spaceName}` : "← Back";

      let h = `<div class="oaw-msgr-shell${(cur || st.activeRoom) ? " has-active" : ""}">`;
      h += '<header class="oaw-msgr-head">';
      h += '<div class="oaw-msgr-head-left">';
      if (typeof cfg.onBack === "function") {
        h += `<button type="button" class="btn sm" data-mact="exit">${esc(backLabel)}</button>`;
      }
      const rtMeta = typeof cfg.getRealtimeMeta === "function" ? cfg.getRealtimeMeta() : null;
      const liveLbl = rtMeta
        ? (rtMeta.modeLabel + (rtMeta.onlineCount > 0 ? ` · ${rtMeta.onlineCount} online` : ""))
        : "LIVE";
      const bellSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px;margin-right:4px"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
      h += `<div class="oaw-msgr-title"><h2>Messenger</h2><span class="chip i" style="font-size:10px;padding:1px 6px">Aionyn</span><span class="oaw-msgr-live-pill"><span class="oaw-msgr-dot"></span>${esc(liveLbl)}</span></div>`;
      h += "</div>";
      h += '<div class="oaw-msgr-head-actions">';
      if (rtMeta) {
        h += `<button type="button" class="btn sm${rtMeta.alertsOn ? " is-on" : ""}" data-act="togglealerts" title="${rtMeta.alertsOn ? "Desktop alerts active" : "Enable desktop alerts"}">${bellSvg}${rtMeta.alertsOn ? "Alerts On" : "Alerts"}</button>`;
        if (rtMeta.relay && rtMeta.relay.enabled) {
          h += `<button type="button" class="btn sm" data-act="openrelaymodal" title="AitherRelay bridge">⇄ Relay: ${esc(rtMeta.relay.roomId)}</button>`;
        } else if (rtMeta.relay && rtMeta.relay.canConfigure) {
          h += '<button type="button" class="btn sm" data-act="openrelaymodal" title="Bind an AitherRelay room">⇄ Bind AitherRelay</button>';
        }
      }
      h += '<button type="button" class="btn sm" data-act="theme" title="Switch openAW theme">Theme</button>';
      h += '<button type="button" class="btn sm" data-mact="copylink" title="Copy direct Messenger URL">Copy Link</button>';
      h += '<button type="button" class="btn sm" data-mact="refresh" title="Refresh now">↻</button>';
      h += "</div></header>";

      h += '<div class="oaw-msgr-grid">';
      h += '<aside class="oaw-msgr-rail">';
      h += '<div class="oaw-dock-tabs" role="tablist" aria-label="Messenger sections" style="padding:6px 8px 0">' +
        `<button type="button" role="tab" class="oaw-dock-tab${st.railTab === "chats" ? " on" : ""}" data-mact="rail-tab" data-tab="chats">Chats${st.conversations.length ? " (" + st.conversations.length + ")" : ""}</button>` +
        `<button type="button" role="tab" class="oaw-dock-tab${st.railTab === "rooms" ? " on" : ""}" data-mact="rail-tab" data-tab="rooms">Rooms${st.rooms.length ? " (" + st.rooms.length + ")" : ""}</button>` +
        `<button type="button" role="tab" class="oaw-dock-tab${st.railTab === "people" ? " on" : ""}" data-mact="rail-tab" data-tab="people">People${st.profiles.length ? " (" + st.profiles.length + ")" : ""}</button>` +
        "</div>";
      h += '<form class="oaw-dm-new" data-mform="start">';
      const searchPh = st.railTab === "people" ? "Search people, @handle, skills…" : "Search or DM (@login)…";
      h += `<input type="text" class="oaw-soc-input" name="new_peer" value="${esc(st.query)}" placeholder="${esc(searchPh)}" autocomplete="off" aria-label="Search conversations, people, or enter username">`;
      h += `<button type="submit" class="btn sm primary"${st.starting ? " disabled" : ""}>${st.starting ? "…" : "Start"}</button>`;
      h += `<button type="button" class="oaw-group-btn${st.groupOpen ? " is-on" : ""}" data-mact="group-toggle" title="Create multi-person group chat">+ Group</button>`;
      h += `<button type="button" class="oaw-group-btn${st.activeRoom && st.activeRoom.startWizard ? " is-on" : ""}" data-mact="new-meeting" title="Start or schedule a Company Room meeting">+ Meet</button>`;
      h += "</form>";
      h += `<div class="oaw-msgr-rail-body" id="oawMsgrRailBody">${renderRailHtml()}</div>`;
      h += "</aside>";

      h += '<section class="oaw-msgr-thread">';
      if (st.activeRoom) {
        h += '<div class="oaw-msgr-room-wrap" id="oawMsgrRoomMount"></div>';
      } else {
        if (cur) {
          h += `<div class="oaw-dm-pane-head" id="oawMsgrThreadHead">${renderThreadHeadHtml(cur)}</div>`;
        }
        h += `<div class="oaw-dm-stream oaw-msgr-stream" id="oawMsgrStream">${renderStreamHtml(cur)}</div>`;
        h += '<button type="button" class="oaw-msgr-jump" id="oawMsgrJump" data-mact="jump-bottom" hidden>↓ New messages</button>';
        if (cur) {
          const composePlaceholder = isGroupConv(cur)
            ? `Message ${convTitleOf(cur)}… (Enter to send, Shift+Enter for new line)`
            : `Message @${peerLogin}… (Enter to send, Shift+Enter for new line)`;
          h += '<form class="oaw-dm-compose oaw-msgr-compose" data-mform="send">';
          h += `<textarea class="oaw-soc-textarea" name="dm_body" rows="1" placeholder="${esc(composePlaceholder)}">${esc(st.draft)}</textarea>`;
          h += `<button type="submit" class="btn sm primary"${st.sending ? " disabled" : ""}>${st.sending ? "…" : "Send"}</button>`;
          h += "</form>";
        }
      }
      h += "</section></div></div>";

      mountEl.innerHTML = h;
      if (st.activeRoom) {
        const roomMount = mountEl.querySelector("#oawMsgrRoomMount");
        if (roomMount && global.OpenAWWorkspaceSwarms && typeof global.OpenAWWorkspaceSwarms.mountSwarmsCompute === "function") {
          const rm = st.activeRoom;
          global.OpenAWWorkspaceSwarms.mountSwarmsCompute(roomMount, {
            slug: rm.slug,
            projectName: rm.name || rm.slug,
            signedIn: true,
            initialSubtab: "rooms",
            focusedRoom: true,
            initialRoomId: rm.roomId || "",
            startWizard: Boolean(rm.startWizard),
            onLeaveRoom: () => {
              st.activeRoom = null;
              loadMyRooms();
              renderFull();
            },
            onOpenSpace: typeof cfg.onOpenRoom === "function"
              ? () => { cleanup(); cfg.onOpenRoom(rm.slug, rm.roomId || ""); }
              : null,
          });
        }
      }
      const stream = mountEl.querySelector("#oawMsgrStream");
      if (stream) stream.scrollTop = stream.scrollHeight;
      const wantFocus = optsRender && optsRender.focus;
      if (wantFocus === "dm_body") {
        const ta = mountEl.querySelector('textarea[name="dm_body"]');
        if (ta) ta.focus();
      } else if (wantFocus === "new_peer") {
        const inp = mountEl.querySelector('input[name="new_peer"]');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    }

    async function loadSpaceMembers() {
      if (!cfg.spaceSlug) return;
      try {
        const res = await apiFetch("GET", `/api/projects/${encodeURIComponent(cfg.spaceSlug)}/members`);
        if (!isConnected()) return;
        st.spaceMembers = Array.isArray(res && res.members) ? res.members : [];
        patchRailOnly();
      } catch (_) {}
    }

    async function loadMyRooms() {
      try {
        const [roomRes, evRes] = await Promise.all([
          apiFetch("GET", "/api/my/rooms").catch(() => null),
          apiFetch("GET", "/api/events?upcoming=1&limit=12").catch(() => null),
        ]);
        if (!isConnected()) return;
        if (roomRes && Array.isArray(roomRes.rooms)) st.rooms = roomRes.rooms;
        if (roomRes && Array.isArray(roomRes.workspaces) && roomRes.workspaces.length) st.workspaces = roomRes.workspaces;
        else if (roomRes && Array.isArray(roomRes.projects) && roomRes.projects.length) st.workspaces = roomRes.projects;
        if (evRes && Array.isArray(evRes.events)) st.meetings = evRes.events;
        patchRailOnly();
      } catch (_) {}
    }

    async function loadProfilesForGroup() {
      if (st.profilesLoaded) return;
      try {
        const res = await apiFetch("GET", "/api/profiles?limit=60");
        if (!isConnected()) return;
        st.profiles = Array.isArray(res && res.profiles) ? res.profiles : [];
        st.profilesLoaded = true;
        patchRailOnly();
      } catch (_) {
        st.profilesLoaded = true;
      }
    }

    async function createGroupChat() {
      const logins = Array.from(st.groupSelected).filter((l) => l && l !== myLogin);
      if (logins.length < 2 || st.groupCreating) {
        if (logins.length < 2) toast("Select at least 2 teammates for a group chat");
        return;
      }
      const title = String(st.groupTitle || "Team Chat").trim() || "Team Chat";
      st.groupCreating = true;
      patchRailOnly();
      try {
        const res = await apiFetch("POST", "/api/dms/groups", { title, member_logins: logins });
        if (!isConnected()) return;
        const conv = (res && res.conversation) || res;
        st.groupCreating = false;
        st.groupOpen = false;
        st.groupSelected = new Set();
        st.groupTitle = "Team Chat";
        st.groupCustomInput = "";
        await loadConversations(true);
        if (!isConnected()) return;
        if (conv && conv.id) {
          if (!st.conversations.some((c) => String(c.id) === String(conv.id))) {
            st.conversations.unshift(conv);
          }
          await selectConversation(conv.id);
        } else {
          renderFull();
        }
        toast(`Created group "${title}"`);
      } catch (err) {
        if (!isConnected()) return;
        st.groupCreating = false;
        patchRailOnly();
        errToast(err);
      }
    }

    async function loadConversations(silent) {
      if (!silent) {
        st.loadingList = true;
        patchRailOnly();
      }
      try {
        const res = await apiFetch("GET", "/api/dms");
        if (!isConnected()) return;
        const incoming = Array.isArray(res && res.conversations) ? res.conversations : [];
        const prevUpdated = new Map(st.conversations.map((c) => [String(c.id), String(c.last_message_at || c.updated_at || "")]));
        for (const c of incoming) {
          const cid = String(c.id);
          const stamp = String(c.last_message_at || c.updated_at || "");
          if (silent && prevUpdated.has(cid) && prevUpdated.get(cid) !== stamp && cid !== String(st.activeId || "")) {
            st.unreadIds.add(cid);
          }
        }
        st.conversations = incoming;
        st.loadingList = false;
        if (silent) patchRailOnly();
        else renderFull();
      } catch (e) {
        if (!isConnected()) return;
        st.loadingList = false;
        st.error = (e && e.message) || "Could not load direct messages";
        if (!silent) renderFull();
      }
    }

    async function loadMessages(convId, silent) {
      if (!convId || !isConnected()) return;
      if (!silent) {
        st.loadingMsgs = true;
        st.error = "";
        patchStreamOnly(true);
      }
      try {
        const res = await apiFetch("GET", `/api/dms/${encodeURIComponent(convId)}/messages`);
        if (!isConnected() || String(st.activeId) !== String(convId)) return;
        const msgs = Array.isArray(res && res.messages) ? res.messages : [];
        const key = msgs.length ? `${msgs.length}:${msgs[msgs.length - 1].id}` : "0";
        const changed = key !== st.lastRenderedMsgKey || !silent;
        st.messages = msgs;
        st.loadingMsgs = false;
        st.lastRenderedMsgKey = key;
        st.unreadIds.delete(String(convId));
        if (changed) {
          patchStreamOnly(!silent);
          patchRailOnly();
        }
      } catch (e) {
        if (!isConnected()) return;
        st.loadingMsgs = false;
        if (!silent) {
          st.error = (e && e.message) || "Could not load conversation";
          patchStreamOnly(true);
        }
      }
    }

    async function selectConversation(convId) {
      st.activeRoom = null;
      st.activeId = convId;
      st.draft = "";
      st.error = "";
      st.lastRenderedMsgKey = "";
      st.unreadIds.delete(String(convId));
      const cur = activeConv();
      if (cur && typeof cfg.onPeerChange === "function") {
        cfg.onPeerChange(isGroupConv(cur) ? null : (loginOf(cur.peer) || cur.peer_login || null));
      }
      renderFull({ focus: "dm_body" });
      await loadMessages(convId, false);
    }

    async function startDmWith(rawLogin) {
      const target = cleanHandle(rawLogin);
      if (!target) {
        toast("Enter a @login to message");
        return;
      }
      if (target.toLowerCase() === myLogin) {
        toast("You cannot DM yourself");
        return;
      }
      const existing = st.conversations.find((c) => (loginOf(c.peer) || String(c.peer_login || "")).toLowerCase() === target.toLowerCase());
      if (existing) {
        st.query = "";
        await selectConversation(existing.id);
        return;
      }
      st.starting = true;
      renderFull();
      try {
        const res = await apiFetch("POST", "/api/dms/start", { to_login: target });
        if (!isConnected()) return;
        const conv = (res && res.conversation) || res;
        st.query = "";
        st.starting = false;
        await loadConversations(true);
        if (!isConnected()) return;
        if (conv && conv.id) {
          if (!st.conversations.some((c) => String(c.id) === String(conv.id))) {
            st.conversations.unshift({
              id: conv.id,
              peer: conv.peer || { login: target, name: target },
              last_message: "",
              updated_at: new Date().toISOString(),
            });
          }
          await selectConversation(conv.id);
        }
      } catch (err) {
        if (!isConnected()) return;
        st.starting = false;
        renderFull({ focus: "new_peer" });
        errToast(err);
      }
    }

    async function sendCurrentDm() {
      if (!st.activeId || st.sending) return;
      const ta = mountEl.querySelector('textarea[name="dm_body"]');
      const body = String((ta ? ta.value : st.draft) || "").trim();
      if (!body) return;
      st.sending = true;
      const sendBtn = mountEl.querySelector('form[data-mform="send"] button[type="submit"]');
      if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = "…"; }
      try {
        await apiFetch("POST", `/api/dms/${encodeURIComponent(st.activeId)}/messages`, { body });
        if (!isConnected()) return;
        st.draft = "";
        st.sending = false;
        if (ta) { ta.value = ""; ta.style.height = "auto"; ta.focus(); }
        if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = "Send"; }
        st.lastRenderedMsgKey = "";
        await loadMessages(st.activeId, false);
        loadConversations(true);
      } catch (err) {
        if (!isConnected()) return;
        st.sending = false;
        if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = "Send"; }
        if (ta) ta.focus();
        errToast(err);
      }
    }

    mountEl.oninput = (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === "new_peer") {
        st.query = t.value;
        patchRailOnly();
      } else if (t.name === "msgr_group_title") {
        st.groupTitle = t.value;
      } else if (t.name === "msgr_group_add") {
        st.groupCustomInput = t.value;
      } else if (t.name === "dm_body") {
        st.draft = t.value;
        t.style.height = "auto";
        t.style.height = Math.min(140, t.scrollHeight) + "px";
      }
    };

    mountEl.onkeydown = (e) => {
      if (e.target && e.target.name === "dm_body" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendCurrentDm();
      }
    };

    mountEl.onsubmit = (e) => {
      const form = e.target.closest("[data-mform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-mform");
      if (ft === "start") startDmWith(st.query);
      else if (ft === "send") sendCurrentDm();
    };

    mountEl.onclick = (e) => {
      const btn = e.target.closest("[data-mact]");
      if (!btn) return;
      const act = btn.getAttribute("data-mact");
      if (act === "exit") {
        cleanup();
        if (typeof cfg.onBack === "function") cfg.onBack();
      } else if (act === "rail-tab") {
        const nextTab = btn.getAttribute("data-tab") || "chats";
        st.railTab = nextTab;
        if (nextTab === "people" && !st.profilesLoaded) loadProfilesForGroup();
        if (nextTab === "rooms") loadMyRooms();
        renderFull();
      } else if (act === "refresh") {
        loadConversations(true);
        if (st.railTab === "people") loadProfilesForGroup();
    loadMyRooms();
        if (st.activeId) loadMessages(st.activeId, false);
      } else if (act === "group-toggle") {
        st.groupOpen = !st.groupOpen;
        renderFull();
        if (st.groupOpen) loadProfilesForGroup();
      } else if (act === "group-close") {
        st.groupOpen = false;
        renderFull();
      } else if (act === "group-pick") {
        const l = cleanHandle(btn.getAttribute("data-login") || "").toLowerCase();
        if (l && l !== myLogin) {
          if (st.groupSelected.has(l)) st.groupSelected.delete(l);
          else st.groupSelected.add(l);
          patchRailOnly();
        }
      } else if (act === "group-add-login") {
        const raw = String(st.groupCustomInput || "").split(/[,\s]+/).map((x) => cleanHandle(x).toLowerCase()).filter((x) => x && x !== myLogin);
        if (raw.length) {
          for (const l of raw) st.groupSelected.add(l);
          st.groupCustomInput = "";
          patchRailOnly();
        }
      } else if (act === "group-create") {
        createGroupChat();
      } else if (act === "open-room") {
        const slug = String(btn.getAttribute("data-slug") || "").toLowerCase();
        const rid = btn.getAttribute("data-rid") || "";
        const rmName = btn.getAttribute("data-name") || slug;
        if (slug) {
          st.activeId = null;
          st.activeRoom = { slug, name: rmName, roomId: rid, startWizard: false };
          if (typeof cfg.onPeerChange === "function") cfg.onPeerChange(null);
          renderFull();
        }
      } else if (act === "close-room") {
        const slug = String(btn.getAttribute("data-slug") || "").toLowerCase();
        const rid = String(btn.getAttribute("data-rid") || "");
        const rmName = btn.getAttribute("data-name") || slug;
        if (slug && rid) {
          if (!global.confirm(`End "${rmName}" for everyone? This closes the live room.`)) return;
          apiFetch("POST", `/api/workspaces/${encodeURIComponent(slug)}/rooms/${encodeURIComponent(rid)}/close`, {})
            .then(() => {
              st.rooms = (st.rooms || []).filter((r) => String(r.id) !== rid);
              if (st.activeRoom && (st.activeRoom.roomId === rid || st.activeRoom.slug === slug)) {
                st.activeRoom = null;
              }
              toast(`Closed room "${rmName}"`);
              loadMyRooms();
              renderFull();
            })
            .catch(errToast);
        }
      } else if (act === "new-meeting") {
        const targetSlug = String(cfg.spaceSlug || (st.workspaces[0] && st.workspaces[0].slug) || "openaw").toLowerCase();
        const targetName = String(cfg.spaceName || (st.workspaces[0] && st.workspaces[0].name) || targetSlug);
        st.activeId = null;
        st.activeRoom = { slug: targetSlug, name: targetName, roomId: "", startWizard: true };
        if (typeof cfg.onPeerChange === "function") cfg.onPeerChange(null);
        renderFull();
      } else if (act === "select") {
        const cid = btn.getAttribute("data-cid");
        if (cid) selectConversation(cid);
      } else if (act === "quick-dm") {
        const login = btn.getAttribute("data-login");
        if (login) startDmWith(login);
      } else if (act === "back") {
        st.activeId = null;
        if (typeof cfg.onPeerChange === "function") cfg.onPeerChange(null);
        renderFull();
      } else if (act === "profile") {
        const login = btn.getAttribute("data-login");
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "jump-bottom") {
        const stream = mountEl.querySelector("#oawMsgrStream");
        if (stream) stream.scrollTop = stream.scrollHeight;
        st.hasNewBelow = false;
        const jump = mountEl.querySelector("#oawMsgrJump");
        if (jump) jump.hidden = true;
      } else if (act === "copylink") {
        const cur = activeConv();
        const peerLogin = cur ? (loginOf(cur.peer) || cur.peer_login || "") : "";
        const share = (location.origin || "https://www.openaw.org") + (peerLogin ? `/#m=dm&peer=${encodeURIComponent(peerLogin)}` : "/messages");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(share).then(() => toast("Messenger link copied")).catch(() => toast(share));
        } else {
          toast(share);
        }
      }
    };

    function onVisibility() {
      if (!isConnected()) return;
      if (!document.hidden) {
        loadConversations(true);
        if (st.activeId) loadMessages(st.activeId, true);
      }
    }
    function onRoomsChanged() {
      if (!isConnected()) return;
      loadMyRooms();
    }
    document.addEventListener("visibilitychange", onVisibility);
    global.addEventListener("openaw:rooms-changed", onRoomsChanged);

    renderFull();
    loadSpaceMembers();
    if (st.railTab === "people") loadProfilesForGroup();
    loadMyRooms();

    (async () => {
      await loadConversations(false);
      if (!isConnected()) return;
      if (cfg.initialPeer) {
        await startDmWith(cfg.initialPeer);
      } else if (st.activeRoom) {
        renderFull();
      } else if (st.conversations.length && global.innerWidth > 760) {
        await selectConversation(st.conversations[0].id);
      }
      msgPollTimer = setInterval(() => {
        if (!isConnected() || document.hidden) return;
        if (st.activeId) loadMessages(st.activeId, true);
      }, 2500);
      listPollTimer = setInterval(() => {
        if (!isConnected() || document.hidden) return;
        loadConversations(true);
      }, 8000);
    })();

    return cleanup;
  }

  /* =====================================================================
   * 4b. LINKEDIN-STYLE PERSISTENT BOTTOM-RIGHT MESSAGING DOCK
   * ===================================================================== */
  let _dockState = null;

  function mountMessagingDock(opts) {
    const cfg = opts || {};
    const me = getMe();
    let wrap = document.getElementById("oawMsgDock");
    if (!me) {
      if (wrap) wrap.remove();
      document.body.classList.remove("oaw-has-dock");
      if (_dockState && _dockState.timer) { clearInterval(_dockState.timer); }
      _dockState = null;
      return null;
    }
    document.body.classList.add("oaw-has-dock");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "oawMsgDock";
      wrap.className = "oaw-dock-wrap";
      wrap.setAttribute("aria-label", "Messaging dock");
      document.body.appendChild(wrap);
    }

    if (_dockState && _dockState.wrap === wrap) {
      _dockState.cfg = Object.assign(_dockState.cfg, cfg);
      wrap.hidden = !!_dockState.cfg.hidden;
      return _dockState.api;
    }
    if (_dockState && _dockState.timer) clearInterval(_dockState.timer);

    const myLogin = String(me.login || "").toLowerCase();
    const myId = String(me.id || "");
    const st = {
      wrap,
      cfg: Object.assign({ hidden: false }, cfg),
      drawerOpen: false,
      drawerTab: "chats", // "chats" | "rooms" | "people" | "tools"
      themeOpen: false,
      rooms: [],
      meetings: [],
      roomsLoaded: false,
      groupOpen: false,
      groupTitle: "Team Chat",
      groupSelected: new Set(),
      groupCustomInput: "",
      groupCreating: false,
      query: "",
      peopleQuery: "",
      profiles: [],
      profilesLoaded: false,
      conversations: [],
      unreadIds: new Set(),
      openChats: [], // [{ convId, peer: { login, name }, minimized: false, messages: [], draft: "", sending: false, lastKey: "" }]
      timer: null,
      tick: 0,
    };

    const FALLBACK_THEMES = [
      { id: "aither", label: "Aither", icon: "✦", tag: "cyan", snow: false },
      { id: "dark", label: "Obsidian", icon: "◆", tag: "dark", snow: false },
      { id: "light", label: "Daylight", icon: "○", tag: "light", snow: false },
      { id: "nixmas", label: "Nixmas", icon: "✳", tag: "snow", snow: true },
      { id: "frost", label: "Frost", icon: "❖", tag: "snow", snow: true },
      { id: "hearth", label: "Hearth", icon: "◈", tag: "warm", snow: false },
    ];

    function getThemeCatalog() {
      const api = global.OpenAWThemes;
      const list = (api && Array.isArray(api.THEMES) && api.THEMES.length) ? api.THEMES : FALLBACK_THEMES;
      const curId = (api && typeof api.getTheme === "function")
        ? api.getTheme()
        : (document.documentElement.getAttribute("data-theme") || "aither");
      const snowMode = (api && typeof api.getSnowMode === "function") ? api.getSnowMode() : "heavy";
      const curMeta = list.find((t) => t.id === curId) || list[0];
      return { list, curId, curMeta, snowMode };
    }

    function renderThemePopoverHtml() {
      if (!st.themeOpen) return "";
      const { list, curId, curMeta, snowMode } = getThemeCatalog();
      let h = '<div class="oaw-dock-theme-pop" role="dialog" aria-label="Choose theme">';
      h += '<div class="oaw-theme-head"><span>openAW Themes</span><span>Saved</span></div>';
      for (const t of list) {
        h += `<button type="button" class="oaw-theme-opt" data-dact="pick-theme" data-tid="${esc(t.id)}" aria-pressed="${t.id === curId ? "true" : "false"}">` +
          `<span class="oaw-theme-opt-left"><span class="oaw-swatch s-${esc(t.id)}"></span><span>${esc(t.label)}</span></span>` +
          `<span class="oaw-theme-tag">${esc(t.tag || "")}</span>` +
          "</button>";
      }
      if (curMeta && curMeta.snow) {
        const sLbl = snowMode === "heavy" ? "Snow: Heavy" : snowMode === "gentle" ? "Snow: Gentle" : "Snow: Off";
        h += '<div class="oaw-snow-row">' +
          `<button type="button" class="oaw-snow-btn" data-dact="cycle-snow">${esc(sLbl)}</button>` +
          '<button type="button" class="oaw-snow-btn" data-dact="shake-snow">Shake</button>' +
          "</div>";
      }
      h += "</div>";
      return h;
    }

    function renderToolsTabHtml() {
      const login = String(me.login || "");
      const items = [
        { act: "openappshub", icon: toolSvg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'), title: "Workspace Apps", sub: "Browse & install free open-source apps" },
        { act: "openwsagents", icon: toolSvg('<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/>'), title: "Agents & MCP", sub: "Activate agents & secure MCP endpoints" },
        { act: "openmyos", tab: "strata", icon: toolSvg('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'), title: "Files & Strata", sub: "Workspace documents & cloud storage" },
        { act: "openmyos", tab: "lockbox", icon: toolSvg('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'), title: "Encrypted Lockbox", sub: "Personal secrets & API tokens" },
        { act: "openmyos", tab: "brain", icon: toolSvg('<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4"/>'), title: "Agent Brain & KB", sub: "Synced Company Brain & worlds" },
        { act: "openmyos", tab: "sessions", icon: toolSvg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'), title: "Agent Sessions", sub: "Recent threads & active sessions" },
        { act: "openevents", icon: toolSvg('<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'), title: "Calendar & Events", sub: "Upcoming community & space events" },
        { act: "openopps", icon: toolSvg('<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>'), title: "Bounties", sub: "Open tasks & contributor opportunities" },
        { act: "opennews", icon: toolSvg('<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/>'), title: "News Wire", sub: "Collective releases & updates" },
      ];
      let h = '<div class="oaw-dock-list-scroll">';
      h += '<div class="oaw-dock-acct-card">';
      h += '<div class="oaw-dock-acct-top">';
      h += `<button type="button" class="oaw-dock-acct-id" data-act="viewprofile" data-login="${esc(login)}" data-dact="tool-jump" title="View your openAW profile (@${esc(login)})">`;
      h += `${avatar(login, 28)}<span><b>@${esc(login)}</b><small>View profile</small></span></button>`;
      h += "</div>";
      h += '<div class="oaw-dock-acct-btns">';
      h += '<button type="button" class="oaw-dock-acct-btn" data-act="account" data-dact="tool-jump">Settings</button>';
      h += '<button type="button" class="oaw-dock-acct-btn" data-act="signout" data-dact="tool-jump">Sign out</button>';
      h += "</div></div>";
      for (const it of items) {
        const tabAttr = it.tab ? ` data-tab="${esc(it.tab)}"` : "";
        h += `<button type="button" class="oaw-dock-tool-row" data-act="${esc(it.act)}"${tabAttr} data-dact="tool-jump">` +
          `<span class="oaw-dock-tool-ic" aria-hidden="true">${it.icon}</span>` +
          `<span class="oaw-dock-tool-meta"><b>${esc(it.title)}</b><span>${esc(it.sub)}</span></span>` +
          '<span class="oaw-dock-tool-chev" aria-hidden="true">›</span>' +
          "</button>";
      }
      h += '<a class="oaw-dock-tool-row" href="/nixmas">' +
        `<span class="oaw-dock-tool-ic" aria-hidden="true">${toolSvg('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>')}</span>` +
        '<span class="oaw-dock-tool-meta"><b>25 Days of Nixmas</b><span>Holiday launch calendar &amp; drops</span></span>' +
        '<span class="oaw-dock-tool-chev" aria-hidden="true">↗</span></a>';
      h += "</div>";
      return h;
    }

    function getOnlineList() {
      try {
        const raw = typeof st.cfg.getOnlineLogins === "function" ? st.cfg.getOnlineLogins() : [];
        return Array.isArray(raw) ? raw.map((x) => cleanHandle(x).toLowerCase()).filter((x) => x && x !== myLogin) : [];
      } catch (_) { return []; }
    }

    function renderChatBox(chat) {
      const grp = Boolean(chat.isGroup);
      const peerLogin = cleanHandle(chat.peer && chat.peer.login) || "user";
      const title = grp ? (String(chat.title || "").trim() || "Group Chat") : ((chat.peer && chat.peer.name) || peerLogin);
      const memCount = Array.isArray(chat.members) ? chat.members.length : Number(chat.memberCount || 0);
      const online = !grp && getOnlineList().includes(peerLogin.toLowerCase());
      let h = `<section class="oaw-dock-chat${chat.minimized ? " is-min" : ""}" data-dock-chat="${esc(chat.convId)}">`;
      h += `<div class="oaw-dock-head" data-dact="chat-toggle" data-cid="${esc(chat.convId)}">`;
      h += '<div class="oaw-dock-head-left">';
      h += grp
        ? `<div class="oaw-msgr-av-wrap">${groupAvatarHtml(24)}</div>`
        : `<div class="oaw-msgr-av-wrap">${avatar(peerLogin, 24)}${online ? '<span class="oaw-msgr-av-dot"></span>' : ""}</div>`;
      h += `<span class="oaw-dock-title">${esc(title)}</span>`;
      if (grp && memCount > 0) h += `<span class="oaw-group-badge">${memCount}</span>`;
      h += "</div>";
      h += '<div class="oaw-dock-head-acts">';
      h += `<button type="button" class="oaw-dock-ibtn" data-dact="chat-expand" data-login="${esc(grp ? "" : peerLogin)}" title="Open in full-page Messenger">⤢</button>`;
      h += `<button type="button" class="oaw-dock-ibtn" data-dact="chat-min" data-cid="${esc(chat.convId)}" title="${chat.minimized ? "Expand" : "Minimize"}">${chat.minimized ? "⌃" : "—"}</button>`;
      h += `<button type="button" class="oaw-dock-ibtn" data-dact="chat-close" data-cid="${esc(chat.convId)}" title="Close">✕</button>`;
      h += "</div></div>";
      if (!chat.minimized) {
        h += `<div class="oaw-dock-stream" data-dock-stream="${esc(chat.convId)}">`;
        h += renderChatMessagesHtml(chat);
        h += "</div>";
        h += `<form class="oaw-dock-compose" data-dform="chat-send" data-cid="${esc(chat.convId)}">`;
        h += `<textarea class="oaw-soc-textarea" name="dock_body" data-cid="${esc(chat.convId)}" rows="1" placeholder="${esc(grp ? `Message ${title}…` : `Message @${peerLogin}…`)}">${esc(chat.draft)}</textarea>`;
        h += `<button type="submit" class="btn sm primary"${chat.sending ? " disabled" : ""}>${chat.sending ? "…" : "Send"}</button>`;
        h += "</form>";
      }
      h += "</section>";
      return h;
    }

    function renderChatMessagesHtml(chat) {
      const grp = Boolean(chat.isGroup);
      const peerLogin = cleanHandle(chat.peer && chat.peer.login) || "user";
      if (chat.loading) return '<div class="oaw-soc-empty" style="margin:auto">Loading…</div>';
      if (!chat.messages.length) {
        return grp
          ? `<div class="oaw-soc-empty" style="margin:auto">Say hello to <b>${esc(chat.title || "the group")}</b></div>`
          : `<div class="oaw-soc-empty" style="margin:auto">Say hello to <b>@${esc(peerLogin)}</b></div>`;
      }
      let h = "";
      for (const m of chat.messages) {
        const senderLogin = String(m.sender_login || loginOf(m.sender) || "").toLowerCase();
        const isMine = !!m.is_me || !!m.is_mine || (myId && String(m.sender_id || "") === myId) || (myLogin && senderLogin === myLogin);
        h += `<div class="oaw-msgr-msg${isMine ? " mine" : ""}" style="max-width:86%;padding:7px 10px">`;
        if (grp && !isMine && senderLogin) {
          h += `<div class="oaw-dock-sender">@${esc(senderLogin)}</div>`;
        }
        h += `<div class="oaw-dm-msg-body" style="font-size:12.5px">${linkifyDmBody(m.body || "")}</div>`;
        h += `<div class="oaw-soc-time" style="font-size:10px">${esc(ago(m.created_at))}</div>`;
        h += "</div>";
      }
      return h;
    }

    function renderDockGroupCreatorHtml() {
      if (!st.groupOpen) return "";
      const seen = new Set(Array.from(st.groupSelected));
      for (const l of getOnlineList()) if (l && l !== myLogin) seen.add(l);
      for (const c of st.conversations) {
        if (!isGroupConv(c)) {
          const l = cleanHandle(loginOf(c.peer) || c.peer_login || "").toLowerCase();
          if (l && l !== myLogin) seen.add(l);
        }
      }
      for (const pr of st.profiles) {
        const l = cleanHandle(pr.login || "").toLowerCase();
        if (l && l !== myLogin) seen.add(l);
      }
      const chips = Array.from(seen).slice(0, 16);
      const picked = Array.from(st.groupSelected);
      let h = '<div class="oaw-group-creator">';
      h += '<div class="oaw-group-creator-head"><span>New Group Chat</span><button type="button" class="oaw-dock-ibtn" data-dact="group-close" title="Close" style="width:22px;height:22px">✕</button></div>';
      h += `<input type="text" class="oaw-soc-input" name="dock_group_title" value="${esc(st.groupTitle)}" placeholder="Group name (e.g. Team Chat)" autocomplete="off" style="padding:5px 8px;font-size:12px">`;
      h += '<div class="oaw-group-add-row">';
      h += `<input type="text" class="oaw-soc-input" name="dock_group_add" value="${esc(st.groupCustomInput)}" placeholder="Add @login…" autocomplete="off">`;
      h += '<button type="button" class="btn sm" data-dact="group-add-login">Add</button>';
      h += "</div>";
      if (chips.length) {
        h += '<div class="oaw-group-chips">';
        for (const l of chips) {
          const on = st.groupSelected.has(l);
          h += `<button type="button" class="oaw-group-chip${on ? " is-picked" : ""}" data-dact="group-pick" data-login="${esc(l)}">${on ? "✓ " : "+ "}@${esc(l)}</button>`;
        }
        h += "</div>";
      }
      h += '<div class="oaw-group-foot">';
      h += `<span class="oaw-group-creator-sub">${picked.length >= 2 ? `${picked.length} selected` : `Pick ${2 - picked.length} more`}</span>`;
      h += `<button type="button" class="btn sm primary" data-dact="group-create"${picked.length < 2 || st.groupCreating ? " disabled" : ""}>${st.groupCreating ? "Creating…" : "Create Group"}</button>`;
      h += "</div></div>";
      return h;
    }

    function renderDrawerBodyHtml() {
      const online = getOnlineList();
      if (st.drawerTab === "tools") {
        return renderToolsTabHtml();
      }
      if (st.drawerTab === "rooms") {
        const wsList = typeof st.cfg.getWorkspaces === "function" ? (st.cfg.getWorkspaces() || []) : [];
        const seenSlugs = new Set();
        const rows = [];
        for (const r of (st.rooms || [])) {
          const sl = String(r.project_slug || r.workspace_slug || r.slug || "").toLowerCase();
          if (!sl) continue;
          seenSlugs.add(sl);
          const cnt = Number(r.active_participants || r.participant_count || r.active_count || (Array.isArray(r.participants) ? r.participants.length : 0) || 0);
          rows.push({ slug: sl, roomId: r.id || "", title: String(r.title || r.name || (sl + " Room")), sub: "s/" + sl + (cnt > 0 ? (" · " + cnt + " live") : " · Live"), live: true });
        }
        for (const w of wsList) {
          const sl = String(w.slug || "").toLowerCase();
          if (!sl || seenSlugs.has(sl)) continue;
          seenSlugs.add(sl);
          rows.push({ slug: sl, roomId: "", title: String(w.name || sl), sub: "s/" + sl + " · Company Room", live: false });
        }
        const defaultSlug = String((wsList[0] && wsList[0].slug) || (rows[0] && rows[0].slug) || "openaw").toLowerCase();
        const defaultName = String((wsList[0] && wsList[0].name) || (rows[0] && rows[0].title) || defaultSlug);
        let h = '<div class="oaw-dock-room-head">';
        h += `<button type="button" class="btn sm primary" style="width:100%" data-dact="dock-new-meeting" data-slug="${esc(defaultSlug)}" data-name="${esc(defaultName)}">+ Start / Schedule Meeting</button>`;
        h += "</div>";
        h += '<div class="oaw-dock-list-scroll">';
        if (!st.roomsLoaded && !rows.length) {
          h += '<div class="oaw-soc-empty">Loading Company Rooms &amp; Meetings…</div>';
        } else {
          if (rows.length) {
            h += '<div class="oaw-msgr-sec-lbl" style="padding:2px 2px 4px">Company Rooms</div>';
            for (const rm of rows.slice(0, 8)) {
              h += `<button type="button" class="oaw-room-row" data-dact="dock-open-room" data-slug="${esc(rm.slug)}" data-name="${esc(rm.title)}" data-rid="${esc(rm.roomId)}">`;
              h += `<span class="oaw-room-ic">${roomCamSvg(13)}</span>`;
              h += `<span class="oaw-room-meta"><b>${esc(rm.title)}</b><span>${rm.live ? '<span class="oaw-msgr-dot" style="margin-right:4px;vertical-align:middle"></span>' : ""}${esc(rm.sub)}</span></span>`;
              h += `<span class="oaw-room-cta">${rm.live ? "Join" : "Open"}</span>`;
              h += "</button>";
            }
          }
          if ((st.meetings || []).length) {
            h += '<div class="oaw-msgr-sec-lbl" style="padding:10px 2px 4px">Upcoming Meetings</div>';
            for (const ev of st.meetings.slice(0, 5)) {
              const evSlug = String(ev.project_slug || defaultSlug).toLowerCase();
              const dt = formatEventDateParts(ev.starts_at);
              h += '<div class="oaw-meet-row">';
              h += `<button type="button" class="oaw-room-row" style="flex:1;min-width:0" data-dact="dock-open-room" data-slug="${esc(evSlug)}" data-name="${esc(ev.title || evSlug)}" data-rid="">`;
              h += `<span class="oaw-room-ic">${toolSvg('<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>')}</span>`;
              h += `<span class="oaw-room-meta"><b>${esc(ev.title || "Meeting")}</b><span>${esc((dt.mon ? dt.mon + " " + dt.day + " · " + dt.time : "Scheduled") + " · s/" + evSlug)}</span></span>`;
              h += '<span class="oaw-room-cta">Join</span>';
              h += "</button>";
              if (ev.id) h += `<a class="oaw-meet-ics" href="/api/events/${encodeURIComponent(ev.id)}/ics" download title="Download .ics">.ics</a>`;
              h += "</div>";
            }
          }
          if (!rows.length && !(st.meetings || []).length) {
            h += '<div class="oaw-soc-empty">No rooms or scheduled meetings yet. Click <b>+ Start / Schedule Meeting</b> above.</div>';
          }
        }
        h += "</div>";
        return h;
      }
      if (st.drawerTab === "people") {
        const pq = st.peopleQuery.trim().toLowerCase();
        const rows = (st.profiles || []).filter((pr) => {
          const l = String(pr.login || "").toLowerCase();
          if (!l || l === myLogin) return false;
          if (!pq) return true;
          const hay = `${l} ${pr.name || ""} ${pr.headline || ""} ${(Array.isArray(pr.skills) ? pr.skills.join(" ") : "")}`.toLowerCase();
          return hay.includes(pq);
        });
        let h = '<div class="oaw-dock-list-scroll">';
        if (!st.profilesLoaded) {
          h += '<div class="oaw-soc-empty">Loading people &amp; skills…</div>';
        } else if (!rows.length) {
          h += '<div class="oaw-soc-empty">No matching people.</div>';
        } else {
          for (const pr of rows.slice(0, 40)) {
            const pl = cleanHandle(pr.login || "");
            const rawName = String(pr.name || "").trim();
            const normName = rawName.replace(/^@+/, "");
            const showDistinctName = Boolean(normName && normName.toLowerCase() !== pl.toLowerCase());
            const isOnline = online.includes(pl.toLowerCase());
            const sub = (pr.headline && String(pr.headline).trim())
              || (Array.isArray(pr.skills) && pr.skills.length ? pr.skills.slice(0, 3).join(" · ") : "openAW member");
            h += '<div class="oaw-person-row">';
            h += `<button type="button" class="oaw-msgr-av-wrap" style="border:0;background:transparent;padding:0;cursor:pointer" data-act="viewprofile" data-login="${esc(pl)}" title="View @${esc(pl)}'s profile">${avatar(pl, 30)}${isOnline ? '<span class="oaw-msgr-av-dot"></span>' : ""}</button>`;
            h += '<div class="oaw-person-meta">';
            h += `<button type="button" class="oaw-person-name" style="border:0;background:transparent;padding:0;text-align:left;cursor:pointer;color:var(--ink)" data-act="viewprofile" data-login="${esc(pl)}">` +
              (showDistinctName ? `${esc(rawName)} <span class="oaw-person-handle">@${esc(pl)}</span>` : `@${esc(pl)}`) + "</button>";
            h += `<span class="oaw-person-sub">${esc(sub)}</span>`;
            h += "</div>";
            h += `<button type="button" class="oaw-person-dm" data-dact="quick-open" data-login="${esc(pl)}">DM</button>`;
            h += "</div>";
          }
        }
        h += "</div>";
        return h;
      }
      const q = st.query.trim().replace(/^@+/, "").toLowerCase();
      const convs = q
        ? st.conversations.filter((c) => {
            const title = convTitleOf(c).toLowerCase();
            const pl = (loginOf(c.peer) || String(c.peer_login || "")).toLowerCase();
            const memHay = convMembersList(c).map((m) => String(m.login || "")).join(" ").toLowerCase();
            return title.includes(q) || pl.includes(q) || memHay.includes(q);
          })
        : st.conversations;

      let h = renderDockGroupCreatorHtml();
      if (online.length) {
        h += '<div class="oaw-msgr-section" style="padding:7px 8px"><div class="oaw-msgr-sec-lbl" style="margin-bottom:4px">Online now</div><div class="oaw-msgr-people">';
        for (const l of online.slice(0, 8)) {
          h += `<button type="button" class="oaw-msgr-person-chip online" data-dact="quick-open" data-login="${esc(l)}"><span class="oaw-msgr-dot"></span><span>@${esc(l)}</span></button>`;
        }
        h += "</div></div>";
      }
      h += '<div class="oaw-dock-list-scroll">';
      if (!convs.length) {
        h += q
          ? `<div class="oaw-soc-empty">Press Start to DM <b>@${esc(q)}</b></div>`
          : '<div class="oaw-soc-empty">No messages yet. Type a @login above or click <b>+ Group</b>.</div>';
      } else {
        for (const c of convs) {
          const grp = isGroupConv(c);
          const pl = loginOf(c.peer) || String(c.peer_login || "user");
          const title = convTitleOf(c);
          const memCount = convMembersList(c).length || Number(c.member_count || 0);
          const rawPrev = typeof c.last_message === "string"
            ? c.last_message
            : (c.last_message && c.last_message.body) || "";
          const prevSender = (c.last_sender_login || (c.last_message && c.last_message.sender_login) || "").trim();
          const prev = rawPrev ? ((grp && prevSender ? "@" + prevSender + ": " : "") + rawPrev) : "";
          const isOnline = !grp && online.includes(pl.toLowerCase());
          const unread = st.unreadIds.has(String(c.id));
          h += `<button type="button" class="oaw-dm-conv${unread ? " unread" : ""}" data-dact="open-conv" data-cid="${esc(c.id)}">`;
          h += grp
            ? `<div class="oaw-msgr-av-wrap">${groupAvatarHtml(30)}</div>`
            : `<div class="oaw-msgr-av-wrap">${avatar(pl, 30)}${isOnline ? '<span class="oaw-msgr-av-dot"></span>' : ""}</div>`;
          h += '<div class="oaw-dm-conv-meta">';
          h += `<div class="oaw-dm-conv-top"><span class="oaw-dm-conv-name" style="font-size:12.5px">${esc(title)}</span>${grp && memCount > 0 ? `<span class="oaw-group-badge">${memCount}</span>` : ""}<span class="oaw-soc-time">${esc(ago(c.last_message_at || c.updated_at))}</span></div>`;
          h += `<span class="oaw-dm-conv-prev" style="font-size:11.5px">${esc(prev || (grp ? `${memCount || 2} members` : ("@" + pl)))}</span>`;
          h += "</div>";
          if (unread) h += '<span class="oaw-msgr-unread-dot"></span>';
          h += "</button>";
        }
      }
      h += "</div>";
      return h;
    }

    function renderDock(focusCid) {
      wrap.hidden = !!st.cfg.hidden;
      const unreadCount = st.unreadIds.size;
      const { curMeta } = getThemeCatalog();
      let h = "";
      for (const chat of st.openChats) h += renderChatBox(chat);
      h += `<section class="oaw-dock-drawer${st.drawerOpen ? " is-open" : ""}">`;
      h += renderThemePopoverHtml();
      h += '<div class="oaw-dock-head" data-dact="drawer-toggle">';
      const rtMeta = typeof st.cfg.getRealtimeMeta === "function" ? st.cfg.getRealtimeMeta() : null;
      const rtCount = rtMeta ? Number(rtMeta.onlineCount || 0) : 0;
      const rtModeLbl = (rtMeta && rtMeta.modeLabel) || "LIVE · FLUX";
      h += '<div class="oaw-dock-head-left">';
      h += '<span class="oaw-msgr-dot"></span>';
      h += '<span class="oaw-dock-title">Messaging</span>';
      if (rtCount > 0) h += `<span class="oaw-dock-flux-pill" title="${esc(rtModeLbl)}">${rtCount} online</span>`;
      if (unreadCount > 0) h += `<span class="oaw-dock-badge">${unreadCount}</span>`;
      h += "</div>";
      h += '<div class="oaw-dock-head-acts">';
      h += `<button type="button" class="oaw-dock-ibtn oaw-dock-theme-btn${st.themeOpen ? " is-on" : ""}" data-dact="theme-toggle" title="Theme: ${esc(curMeta.label)} — click to switch"><span class="oaw-swatch s-${esc(curMeta.id)}"></span></button>`;
      h += `<button type="button" class="oaw-dock-ibtn${st.drawerOpen && st.drawerTab === "tools" ? " is-on" : ""}" data-dact="open-tools" title="AitherOS Tools &amp; Account">${toolSvg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>')}</button>`;
      h += '<button type="button" class="oaw-dock-ibtn" data-dact="open-full" title="Open full-page Messenger (/messages)">⤢</button>';
      h += `<button type="button" class="oaw-dock-ibtn" data-dact="drawer-toggle" title="${st.drawerOpen ? "Collapse" : "Expand"}">${st.drawerOpen ? "⌄" : "⌃"}</button>`;
      h += "</div></div>";
      if (st.drawerOpen) {
        h += '<div class="oaw-dock-body">';
        h += '<div class="oaw-dock-tabs" role="tablist">' +
          `<button type="button" role="tab" class="oaw-dock-tab${st.drawerTab === "chats" ? " on" : ""}" data-dact="dock-tab" data-tab="chats">Chats${st.conversations.length ? " (" + st.conversations.length + ")" : ""}</button>` +
          `<button type="button" role="tab" class="oaw-dock-tab${st.drawerTab === "rooms" ? " on" : ""}" data-dact="dock-tab" data-tab="rooms">Rooms${st.rooms.length ? " (" + st.rooms.length + ")" : ""}</button>` +
          `<button type="button" role="tab" class="oaw-dock-tab${st.drawerTab === "people" ? " on" : ""}" data-dact="dock-tab" data-tab="people">People${st.profiles.length ? " (" + st.profiles.length + ")" : ""}</button>` +
          `<button type="button" role="tab" class="oaw-dock-tab${st.drawerTab === "tools" ? " on" : ""}" data-dact="dock-tab" data-tab="tools">Tools</button>` +
          "</div>";
        if (st.drawerTab === "people") {
          h += '<div class="oaw-dm-new" style="padding:8px">';
          h += `<input type="search" class="oaw-soc-input" name="dock_people_q" value="${esc(st.peopleQuery)}" placeholder="Filter people, skills, roles…" autocomplete="off">`;
          h += "</div>";
        } else if (st.drawerTab === "chats") {
          h += '<form class="oaw-dm-new" data-dform="dock-start" style="padding:8px">';
          h += `<input type="text" class="oaw-soc-input" name="dock_peer" value="${esc(st.query)}" placeholder="Search or DM @login…" autocomplete="off">`;
          h += '<button type="submit" class="btn sm primary">Start</button>';
          h += `<button type="button" class="oaw-group-btn${st.groupOpen ? " is-on" : ""}" data-dact="group-toggle" title="Create group chat">+ Group</button>`;
          h += "</form>";
        }
        h += `<div id="oawDockList" style="flex:1;min-height:0;display:flex;flex-direction:column">${renderDrawerBodyHtml()}</div>`;
        if (rtMeta) {
          const bellIc = toolSvg('<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>');
          h += '<div class="oaw-dock-rt-bar">';
          h += `<span class="oaw-dock-rt-stat"><span class="oaw-msgr-dot"></span>${esc(rtModeLbl)}${rtCount > 0 ? ` · ${rtCount}` : ""}</span>`;
          h += '<div class="oaw-dock-rt-acts">';
          h += `<button type="button" class="oaw-dock-rt-btn${rtMeta.alertsOn ? " is-on" : ""}" data-act="togglealerts" title="${rtMeta.alertsOn ? "Desktop alerts active" : "Enable desktop alerts"}">${bellIc}<span>${rtMeta.alertsOn ? "Alerts On" : "Alerts"}</span></button>`;
          if (rtMeta.relay && rtMeta.relay.enabled) {
            h += `<button type="button" class="oaw-dock-rt-btn is-on" data-act="openrelaymodal" title="AitherRelay bridge → ${esc(rtMeta.relay.relayUrl || "")}">⇄ ${esc(rtMeta.relay.roomId || "Relay")}</button>`;
          } else if (rtMeta.relay && rtMeta.relay.canConfigure) {
            h += '<button type="button" class="oaw-dock-rt-btn" data-act="openrelaymodal" title="Bind an AitherRelay room to this Space">⇄ Bind Relay</button>';
          }
          h += "</div></div>";
        }
        h += "</div>";
      }
      h += "</section>";
      wrap.innerHTML = h;
      for (const chat of st.openChats) {
        if (!chat.minimized) {
          const sEl = wrap.querySelector(`[data-dock-stream="${CSS.escape(String(chat.convId))}"]`);
          if (sEl) sEl.scrollTop = sEl.scrollHeight;
        }
      }
      if (focusCid) {
        const ta = wrap.querySelector(`textarea[data-cid="${CSS.escape(String(focusCid))}"]`);
        if (ta) ta.focus();
      }
    }

    async function refreshConvs(silent) {
      try {
        const res = await apiFetch("GET", "/api/dms");
        const incoming = Array.isArray(res && res.conversations) ? res.conversations : [];
        const prevMap = new Map(st.conversations.map((c) => [String(c.id), String(c.last_message_at || c.updated_at || "")]));
        let changed = incoming.length !== st.conversations.length;
        for (const c of incoming) {
          const cid = String(c.id);
          const stamp = String(c.last_message_at || c.updated_at || "");
          if (prevMap.has(cid) && prevMap.get(cid) !== stamp) {
            changed = true;
            const open = st.openChats.find((x) => String(x.convId) === cid && !x.minimized);
            if (!open) st.unreadIds.add(cid);
          }
        }
        st.conversations = incoming;
        if (!silent || changed) {
          const listEl = wrap.querySelector("#oawDockList");
          if (st.drawerOpen && listEl) listEl.innerHTML = renderDrawerBodyHtml();
          else if (!silent) renderDock();
        }
      } catch (_) {}
    }

    async function refreshChat(chat, silent) {
      if (!chat || !chat.convId) return;
      try {
        const res = await apiFetch("GET", `/api/dms/${encodeURIComponent(chat.convId)}/messages`);
        const msgs = Array.isArray(res && res.messages) ? res.messages : [];
        const key = msgs.length ? `${msgs.length}:${msgs[msgs.length - 1].id}` : "0";
        const changed = key !== chat.lastKey || !silent;
        chat.messages = msgs;
        chat.loading = false;
        chat.lastKey = key;
        st.unreadIds.delete(String(chat.convId));
        if (changed) {
          const sEl = wrap.querySelector(`[data-dock-stream="${CSS.escape(String(chat.convId))}"]`);
          if (sEl) {
            const nearBottom = (sEl.scrollHeight - sEl.scrollTop - sEl.clientHeight) < 80;
            sEl.innerHTML = renderChatMessagesHtml(chat);
            if (!silent || nearBottom) sEl.scrollTop = sEl.scrollHeight;
          }
        }
      } catch (_) {
        chat.loading = false;
      }
    }

    async function openConvInDock(conv) {
      if (!conv || !conv.id) return;
      const cid = String(conv.id);
      st.unreadIds.delete(cid);
      let chat = st.openChats.find((x) => String(x.convId) === cid);
      if (chat) {
        chat.minimized = false;
        renderDock(cid);
        await refreshChat(chat, false);
        return;
      }
      const maxOpen = global.innerWidth > 1200 ? 2 : 1;
      while (st.openChats.length >= maxOpen) st.openChats.shift();
      const grp = isGroupConv(conv);
      chat = {
        convId: cid,
        isGroup: grp,
        title: grp ? convTitleOf(conv) : "",
        members: convMembersList(conv),
        memberCount: convMembersList(conv).length || Number(conv.member_count || 0),
        peer: { login: loginOf(conv.peer) || conv.peer_login || "user", name: nameOf(conv.peer) || conv.peer_login || "user" },
        minimized: false,
        messages: [],
        loading: true,
        draft: "",
        sending: false,
        lastKey: "",
      };
      st.openChats.push(chat);
      renderDock(cid);
      await refreshChat(chat, false);
    }

    async function openPeerInDock(rawLogin) {
      const target = cleanHandle(rawLogin);
      if (!target || target.toLowerCase() === myLogin) return;
      if (!st.conversations.length) await refreshConvs(true);
      const existing = st.conversations.find((c) => (loginOf(c.peer) || String(c.peer_login || "")).toLowerCase() === target.toLowerCase());
      if (existing) {
        await openConvInDock(existing);
        return;
      }
      try {
        const res = await apiFetch("POST", "/api/dms/start", { to_login: target });
        const conv = (res && res.conversation) || res;
        if (conv && conv.id) {
          await refreshConvs(true);
          await openConvInDock(conv);
        }
      } catch (err) {
        errToast(err);
      }
    }

    async function sendInDock(cid) {
      const chat = st.openChats.find((x) => String(x.convId) === String(cid));
      if (!chat || chat.sending) return;
      const ta = wrap.querySelector(`textarea[data-cid="${CSS.escape(String(cid))}"]`);
      const body = String((ta ? ta.value : chat.draft) || "").trim();
      if (!body) return;
      chat.sending = true;
      const btn = wrap.querySelector(`form[data-cid="${CSS.escape(String(cid))}"] button[type="submit"]`);
      if (btn) { btn.disabled = true; btn.textContent = "…"; }
      try {
        await apiFetch("POST", `/api/dms/${encodeURIComponent(cid)}/messages`, { body });
        chat.draft = "";
        chat.sending = false;
        chat.lastKey = "";
        if (ta) { ta.value = ""; ta.style.height = "auto"; ta.focus(); }
        if (btn) { btn.disabled = false; btn.textContent = "Send"; }
        await refreshChat(chat, false);
        refreshConvs(true);
      } catch (err) {
        chat.sending = false;
        if (btn) { btn.disabled = false; btn.textContent = "Send"; }
        errToast(err);
      }
    }

    async function loadProfilesIfNeeded() {
      if (st.profilesLoaded) return;
      try {
        const res = await apiFetch("GET", "/api/profiles?limit=80");
        st.profiles = Array.isArray(res && res.profiles) ? res.profiles : [];
        st.profilesLoaded = true;
        const listEl = wrap.querySelector("#oawDockList");
        if (st.drawerOpen && st.drawerTab === "people" && listEl) listEl.innerHTML = renderDrawerBodyHtml();
      } catch (_) {
        st.profilesLoaded = true;
      }
    }

    async function loadDockRoomsIfNeeded(force) {
      if (st.roomsLoaded && !force) return;
      try {
        const [rmRes, evRes] = await Promise.all([
          apiFetch("GET", "/api/my/rooms").catch(() => null),
          apiFetch("GET", "/api/events?upcoming=1&limit=10").catch(() => null),
        ]);
        if (rmRes && Array.isArray(rmRes.rooms)) st.rooms = rmRes.rooms;
        if (evRes && Array.isArray(evRes.events)) st.meetings = evRes.events;
        st.roomsLoaded = true;
        if (st.drawerOpen && st.drawerTab === "rooms") renderDock();
      } catch (_) {
        st.roomsLoaded = true;
        if (st.drawerOpen && st.drawerTab === "rooms") renderDock();
      }
    }

    wrap.oninput = (e) => {
      const t = e.target;
      if (!t) return;
      if (t.name === "dock_peer") {
        st.query = t.value;
        const listEl = wrap.querySelector("#oawDockList");
        if (listEl) listEl.innerHTML = renderDrawerBodyHtml();
      } else if (t.name === "dock_group_title") {
        st.groupTitle = t.value;
      } else if (t.name === "dock_group_add") {
        st.groupCustomInput = t.value;
      } else if (t.name === "dock_people_q") {
        st.peopleQuery = t.value;
        const listEl = wrap.querySelector("#oawDockList");
        if (listEl) listEl.innerHTML = renderDrawerBodyHtml();
      } else if (t.name === "dock_body") {
        const cid = t.getAttribute("data-cid");
        const chat = st.openChats.find((x) => String(x.convId) === String(cid));
        if (chat) chat.draft = t.value;
        t.style.height = "auto";
        t.style.height = Math.min(96, t.scrollHeight) + "px";
      }
    };

    wrap.onkeydown = (e) => {
      if (e.target && e.target.name === "dock_body" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendInDock(e.target.getAttribute("data-cid"));
      }
    };

    wrap.onsubmit = (e) => {
      const form = e.target.closest("[data-dform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-dform");
      if (ft === "dock-start") {
        const q = st.query;
        st.query = "";
        openPeerInDock(q);
      } else if (ft === "chat-send") {
        sendInDock(form.getAttribute("data-cid"));
      }
    };

    wrap.onclick = (e) => {
      const btn = e.target.closest("[data-dact]");
      if (!btn) return;
      const act = btn.getAttribute("data-dact");
      if (act === "drawer-toggle") {
        if (e.target.closest(".oaw-dock-head-acts") && btn.classList.contains("oaw-dock-head")) return;
        st.themeOpen = false;
        st.drawerOpen = !st.drawerOpen;
        renderDock();
        if (st.drawerOpen) {
          refreshConvs(true);
          if (st.drawerTab === "people") loadProfilesIfNeeded();
          if (st.drawerTab === "rooms") loadDockRoomsIfNeeded();
        }
      } else if (act === "theme-toggle") {
        e.stopPropagation();
        st.themeOpen = !st.themeOpen;
        renderDock();
      } else if (act === "pick-theme") {
        e.stopPropagation();
        const tid = btn.getAttribute("data-tid") || "aither";
        if (global.OpenAWThemes && typeof global.OpenAWThemes.setTheme === "function") {
          global.OpenAWThemes.setTheme(tid);
        } else {
          document.documentElement.setAttribute("data-theme", tid);
        }
        renderDock();
      } else if (act === "cycle-snow") {
        e.stopPropagation();
        if (global.OpenAWThemes && typeof global.OpenAWThemes.setSnowMode === "function") {
          const modes = ["heavy", "gentle", "off"];
          const cur = global.OpenAWThemes.getSnowMode ? global.OpenAWThemes.getSnowMode() : "heavy";
          global.OpenAWThemes.setSnowMode(modes[(modes.indexOf(cur) + 1) % modes.length]);
        }
        renderDock();
      } else if (act === "shake-snow") {
        e.stopPropagation();
        if (global.OpenAWThemes && typeof global.OpenAWThemes.shakeSnow === "function") {
          global.OpenAWThemes.shakeSnow();
        }
      } else if (act === "open-tools") {
        e.stopPropagation();
        st.themeOpen = false;
        if (st.drawerOpen && st.drawerTab === "tools") {
          st.drawerOpen = false;
        } else {
          st.drawerTab = "tools";
          st.drawerOpen = true;
        }
        renderDock();
      } else if (act === "tool-jump") {
        // Allow native document [data-act] handler to run, just close the drawer cleanly
        st.themeOpen = false;
        st.drawerOpen = false;
        setTimeout(() => renderDock(), 0);
      } else if (act === "dock-tab") {
        const rawTab = btn.getAttribute("data-tab");
        const tab = rawTab === "people" ? "people" : (rawTab === "tools" ? "tools" : (rawTab === "rooms" ? "rooms" : "chats"));
        st.drawerTab = tab;
        st.themeOpen = false;
        renderDock();
        if (tab === "people") loadProfilesIfNeeded();
        if (tab === "rooms") loadDockRoomsIfNeeded();
      } else if (act === "dock-open-room" || act === "dock-new-meeting") {
        e.stopPropagation();
        const slug = String(btn.getAttribute("data-slug") || "openaw").toLowerCase();
        const name = String(btn.getAttribute("data-name") || slug);
        const rid = String(btn.getAttribute("data-rid") || "");
        const startWiz = act === "dock-new-meeting";
        st.drawerOpen = false;
        renderDock();
        if (typeof st.cfg.onOpenMessengerRoom === "function") {
          st.cfg.onOpenMessengerRoom({ slug, name, roomId: rid, startWizard: startWiz });
        } else if (typeof CTX.openMessenger === "function") {
          CTX.openMessenger(null);
        }
      } else if (act === "open-full") {
        e.stopPropagation();
        if (typeof CTX.openMessenger === "function") CTX.openMessenger(null);
      } else if (act === "open-conv") {
        const cid = btn.getAttribute("data-cid");
        const conv = st.conversations.find((c) => String(c.id) === String(cid));
        if (conv) openConvInDock(conv);
      } else if (act === "group-toggle") {
        st.groupOpen = !st.groupOpen;
        renderDock();
        if (st.groupOpen) loadProfilesIfNeeded().then(() => {
          const listEl = wrap.querySelector("#oawDockList");
          if (st.drawerOpen && st.drawerTab === "chats" && listEl) listEl.innerHTML = renderDrawerBodyHtml();
        });
      } else if (act === "group-close") {
        st.groupOpen = false;
        renderDock();
      } else if (act === "group-pick") {
        const l = cleanHandle(btn.getAttribute("data-login") || "").toLowerCase();
        if (l && l !== myLogin) {
          if (st.groupSelected.has(l)) st.groupSelected.delete(l);
          else st.groupSelected.add(l);
          const listEl = wrap.querySelector("#oawDockList");
          if (listEl) listEl.innerHTML = renderDrawerBodyHtml();
        }
      } else if (act === "group-add-login") {
        const raw = String(st.groupCustomInput || "").split(/[,\s]+/).map((x) => cleanHandle(x).toLowerCase()).filter((x) => x && x !== myLogin);
        if (raw.length) {
          for (const l of raw) st.groupSelected.add(l);
          st.groupCustomInput = "";
          const listEl = wrap.querySelector("#oawDockList");
          if (listEl) listEl.innerHTML = renderDrawerBodyHtml();
        }
      } else if (act === "group-create") {
        const logins = Array.from(st.groupSelected).filter((l) => l && l !== myLogin);
        if (logins.length < 2 || st.groupCreating) {
          if (logins.length < 2) toast("Pick at least 2 teammates");
          return;
        }
        const title = String(st.groupTitle || "Team Chat").trim() || "Team Chat";
        st.groupCreating = true;
        const listEl = wrap.querySelector("#oawDockList");
        if (listEl) listEl.innerHTML = renderDrawerBodyHtml();
        apiFetch("POST", "/api/dms/groups", { title, member_logins: logins }).then(async (res) => {
          const conv = (res && res.conversation) || res;
          st.groupCreating = false;
          st.groupOpen = false;
          st.groupSelected = new Set();
          st.groupTitle = "Team Chat";
          st.groupCustomInput = "";
          await refreshConvs(true);
          if (conv && conv.id) {
            if (!st.conversations.some((c) => String(c.id) === String(conv.id))) st.conversations.unshift(conv);
            await openConvInDock(conv);
          } else {
            renderDock();
          }
          toast(`Created group "${title}"`);
        }).catch((err) => {
          st.groupCreating = false;
          const el2 = wrap.querySelector("#oawDockList");
          if (el2) el2.innerHTML = renderDrawerBodyHtml();
          errToast(err);
        });
      } else if (act === "quick-open") {
        openPeerInDock(btn.getAttribute("data-login"));
      } else if (act === "chat-min" || act === "chat-toggle") {
        if (act === "chat-toggle" && e.target.closest(".oaw-dock-head-acts")) return;
        const cid = btn.getAttribute("data-cid");
        const chat = st.openChats.find((x) => String(x.convId) === String(cid));
        if (chat) {
          chat.minimized = !chat.minimized;
          renderDock(chat.minimized ? null : cid);
          if (!chat.minimized) refreshChat(chat, false);
        }
      } else if (act === "chat-close") {
        e.stopPropagation();
        const cid = btn.getAttribute("data-cid");
        st.openChats = st.openChats.filter((x) => String(x.convId) !== String(cid));
        renderDock();
      } else if (act === "chat-expand") {
        e.stopPropagation();
        const login = btn.getAttribute("data-login");
        if (typeof CTX.openMessenger === "function") CTX.openMessenger(login || null);
      }
    };

    st.api = {
      setHidden: (flag) => { st.cfg.hidden = !!flag; wrap.hidden = !!flag; },
      syncRealtime: () => {
        if (!wrap || st.cfg.hidden) return;
        const activeTag = document.activeElement && wrap.contains(document.activeElement) ? document.activeElement.tagName : "";
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
        renderDock();
      },
      openPeer: (login) => {
        if (global.innerWidth <= 760 && typeof CTX.openMessenger === "function") {
          CTX.openMessenger(login || null);
          return;
        }
        openPeerInDock(login);
      },
      openTab: (tabName) => {
        const t = String(tabName || "chats").trim().toLowerCase();
        if (global.innerWidth <= 760 && typeof CTX.openMessenger === "function") {
          CTX.openMessenger(null, t);
          return;
        }
        st.drawerOpen = true;
        st.drawerTab = (t === "people" || t === "rooms" || t === "tools") ? t : "chats";
        renderDock();
        if (st.drawerTab === "people") loadProfilesIfNeeded();
        else if (st.drawerTab === "rooms") loadDockRoomsIfNeeded(false);
        else refreshConvs(true);
      },
      toggleDrawer: () => { st.drawerOpen = !st.drawerOpen; renderDock(); if (st.drawerOpen) refreshConvs(true); },
      refresh: () => refreshConvs(true),
    };
    _dockState = st;

    renderDock();
    refreshConvs(true);
    if (!global._oawDockThemeBound) {
      global._oawDockThemeBound = true;
      global.addEventListener("openaw:themechange", () => {
        if (_dockState && _dockState.wrap && typeof _dockState.render === "function") _dockState.render();
      });
    }
    st.render = () => renderDock();
    st.timer = setInterval(() => {
      if (document.hidden || st.cfg.hidden) return;
      st.tick += 1;
      for (const chat of st.openChats) {
        if (!chat.minimized) refreshChat(chat, true);
      }
      if (st.tick % 3 === 0) refreshConvs(true);
    }, 2500);

    return st.api;
  }

  function openDockChat(peerLogin) {
    if (!requireSignIn("direct messages")) return;
    if (window.OpenAW3Pane && typeof window.OpenAW3Pane.isDockOpen === "function" && window.OpenAW3Pane.isDockOpen() && typeof window.OpenAW3Pane.openMessenger === "function") {
      window.OpenAW3Pane.openMessenger(peerLogin || "");
      return;
    }
    if (_dockState && _dockState.api && !_dockState.cfg.hidden) {
      _dockState.api.openPeer(peerLogin);
      return;
    }
    if (typeof CTX.openMessenger === "function") CTX.openMessenger(peerLogin || null);
  }

  function openDmsModal(initialPeerLogin) {
    if (!requireSignIn("direct messages")) return;
    if (typeof CTX.openMessenger === "function") {
      CTX.openMessenger(initialPeerLogin || null);
      return;
    }
    let alive = true;
    let pollTimer = null;
    const box = openModalShell({
      wide: true,
      onClose: () => {
        alive = false;
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      },
    });

    const st = {
      conversations: [],
      loadingList: true,
      activeId: null,
      messages: [],
      loadingMsgs: false,
      newPeer: "",
      draft: "",
      starting: false,
      sending: false,
      error: "",
    };

    function activeConv() {
      return st.conversations.find((c) => String(c.id) === String(st.activeId)) || null;
    }

    function render(opts) {
      if (!alive) return;
      const keepFocus = opts && opts.keepFocus;
      const me = getMe();
      const myLogin = me ? String(me.login || "").toLowerCase() : "";
      const myId = me ? String(me.id || "") : "";
      const cur = activeConv();

      let h = '<div class="oaw-soc-modal-head">';
      h += '<h3>Direct Messages</h3>';
      h += '<button type="button" class="btn sm" data-sact="dm-refresh" title="Refresh messages">↻</button>';
      h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += `<div class="oaw-soc-modal-body oaw-dm-body${cur ? " has-active" : ""}">`;

      // Left pane: conversations list + New DM
      h += '<aside class="oaw-dm-side">';
      h += '<form class="oaw-dm-new" data-sform="dm-start">';
      h += `<input type="text" class="oaw-soc-input" name="new_peer" value="${esc(st.newPeer)}" placeholder="New DM (@login)…" autocomplete="off" aria-label="Start DM with username">`;
      h += `<button type="submit" class="btn sm primary"${st.starting ? " disabled" : ""}>${st.starting ? "…" : "Start"}</button>`;
      h += "</form>";
      h += '<div class="oaw-dm-list">';
      if (st.loadingList) {
        h += '<div class="oaw-soc-empty">Loading conversations…</div>';
      } else if (!st.conversations.length) {
        h += '<div class="oaw-soc-empty">No direct messages yet. Enter a @login above to start one.</div>';
      } else {
        for (const c of st.conversations) {
          const peerLogin = loginOf(c.peer) || String(c.peer_login || "user");
          const peerName = nameOf(c.peer) || peerLogin;
          const isOn = String(c.id) === String(st.activeId);
          const preview =
            typeof c.last_message === "string"
              ? c.last_message
              : c.last_message && c.last_message.body
                ? c.last_message.body
                : "";
          h += `<button type="button" class="oaw-dm-conv${isOn ? " on" : ""}" data-sact="dm-select" data-cid="${esc(c.id)}">`;
          h += avatar(peerLogin, 32);
          h += '<div class="oaw-dm-conv-meta">';
          h += '<div class="oaw-dm-conv-top">';
          h += `<span class="oaw-dm-conv-name">${esc(peerName)}</span>`;
          h += `<span class="oaw-soc-time">${esc(ago(c.updated_at))}</span>`;
          h += "</div>";
          h += `<span class="oaw-dm-conv-prev">${esc(preview || ("@" + peerLogin))}</span>`;
          h += "</div></button>";
        }
      }
      h += "</div></aside>";

      // Right pane: active conversation stream
      h += '<section class="oaw-dm-pane">';
      if (!cur) {
        h += '<div class="oaw-dm-stream"><div class="oaw-soc-empty" style="margin:auto">Select a conversation or start a new DM with any openAW builder.</div></div>';
      } else {
        const peerLogin = loginOf(cur.peer) || String(cur.peer_login || "user");
        const peerName = nameOf(cur.peer) || peerLogin;
        h += '<div class="oaw-dm-pane-head">';
        h += '<button type="button" class="btn sm oaw-dm-back" data-sact="dm-back">←</button>';
        h += avatar(peerLogin, 28);
        h += `<div style="min-width:0;flex:1"><b>${esc(peerName)}</b> <button type="button" class="oaw-soc-handle" data-sact="dm-profile" data-login="${esc(peerLogin)}">@${esc(peerLogin)}</button></div>`;
        h += "</div>";

        h += '<div class="oaw-dm-stream" id="oawDmStream">';
        if (st.error) {
          h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
        } else if (st.loadingMsgs) {
          h += '<div class="oaw-soc-empty" style="margin:auto">Loading messages…</div>';
        } else if (!st.messages.length) {
          h += `<div class="oaw-soc-empty" style="margin:auto">Start of your conversation with @${esc(peerLogin)}.</div>`;
        } else {
          for (const m of st.messages) {
            const senderLogin = String(m.sender_login || loginOf(m.sender) || "").toLowerCase();
            const isMine =
              !!m.is_me ||
              !!m.is_mine ||
              (myId && String(m.sender_id || "") === myId) ||
              (myLogin && senderLogin === myLogin);
            h += `<div class="oaw-dm-msg${isMine ? " mine" : ""}">`;
            h += `<div class="oaw-dm-msg-body">${esc(m.body || "")}</div>`;
            h += `<div class="oaw-soc-time">${esc(ago(m.created_at))}</div>`;
            h += "</div>";
          }
        }
        h += "</div>";

        h += '<form class="oaw-dm-compose" data-sform="dm-send">';
        h += `<textarea class="oaw-soc-textarea" name="dm_body" rows="1" placeholder="Message @${esc(peerLogin)}… (Enter to send)">${esc(st.draft)}</textarea>`;
        h += `<button type="submit" class="btn sm primary"${st.sending ? " disabled" : ""}>${st.sending ? "…" : "Send"}</button>`;
        h += "</form>";
      }
      h += "</section></div>";

      box.innerHTML = h;
      const stream = box.querySelector("#oawDmStream");
      if (stream) stream.scrollTop = stream.scrollHeight;
      if (keepFocus === "dm_body") {
        const ta = box.querySelector('textarea[name="dm_body"]');
        if (ta) ta.focus();
      }
    }

    async function loadConversations(silent) {
      if (!silent) {
        st.loadingList = true;
        render();
      }
      try {
        const res = await apiFetch("GET", "/api/dms");
        if (!alive) return;
        st.conversations = Array.isArray(res && res.conversations) ? res.conversations : [];
        st.loadingList = false;
        render();
      } catch (e) {
        if (!alive) return;
        st.loadingList = false;
        st.error = (e && e.message) || "Could not load direct messages";
        render();
      }
    }

    async function loadMessages(convId, silent) {
      if (!convId) return;
      if (!silent) {
        st.loadingMsgs = true;
        st.error = "";
        render();
      }
      try {
        const res = await apiFetch("GET", `/api/dms/${encodeURIComponent(convId)}/messages`);
        if (!alive || String(st.activeId) !== String(convId)) return;
        const msgs = Array.isArray(res && res.messages) ? res.messages : [];
        const changed = msgs.length !== st.messages.length || !silent;
        st.messages = msgs;
        st.loadingMsgs = false;
        if (changed) {
          const activeEl = document.activeElement;
          const typing = activeEl && activeEl.name === "dm_body";
          render({ keepFocus: typing ? "dm_body" : null });
        }
      } catch (e) {
        if (!alive) return;
        st.loadingMsgs = false;
        if (!silent) {
          st.error = (e && e.message) || "Could not load conversation";
          render();
        }
      }
    }

    async function startDmWith(rawLogin) {
      const target = cleanHandle(rawLogin);
      if (!target) {
        toast("Enter a @login to message");
        return;
      }
      st.starting = true;
      render();
      try {
        const res = await apiFetch("POST", "/api/dms/start", { to_login: target });
        if (!alive) return;
        const conv = (res && res.conversation) || res;
        st.newPeer = "";
        st.starting = false;
        await loadConversations(true);
        if (!alive) return;
        if (conv && conv.id) {
          if (!st.conversations.some((c) => String(c.id) === String(conv.id))) {
            st.conversations.unshift({
              id: conv.id,
              peer: conv.peer || { login: target, name: target },
              last_message: "",
              updated_at: new Date().toISOString(),
            });
          }
          st.activeId = conv.id;
          await loadMessages(conv.id, false);
        }
      } catch (err) {
        if (!alive) return;
        st.starting = false;
        render();
        errToast(err);
      }
    }

    async function sendCurrentDm() {
      if (!st.activeId || st.sending) return;
      const body = String(st.draft || "").trim();
      if (!body) return;
      st.sending = true;
      render();
      try {
        await apiFetch("POST", `/api/dms/${encodeURIComponent(st.activeId)}/messages`, { body });
        if (!alive) return;
        st.draft = "";
        st.sending = false;
        await loadMessages(st.activeId, false);
        loadConversations(true);
        const ta = box.querySelector('textarea[name="dm_body"]');
        if (ta) ta.focus();
      } catch (err) {
        if (!alive) return;
        st.sending = false;
        render({ keepFocus: "dm_body" });
        errToast(err);
      }
    }

    box.oninput = (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === "new_peer") st.newPeer = t.value;
      else if (t.name === "dm_body") st.draft = t.value;
    };

    box.onkeydown = (e) => {
      if (e.target && e.target.name === "dm_body" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendCurrentDm();
      }
    };

    box.onsubmit = (e) => {
      const form = e.target.closest("[data-sform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-sform");
      if (ft === "dm-start") startDmWith(st.newPeer);
      else if (ft === "dm-send") sendCurrentDm();
    };

    box.onclick = (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") closeModal();
      else if (act === "dm-refresh") {
        loadConversations(true);
        if (st.activeId) loadMessages(st.activeId, false);
      } else if (act === "dm-select") {
        const cid = btn.getAttribute("data-cid");
        st.activeId = cid;
        st.draft = "";
        loadMessages(cid, false);
      } else if (act === "dm-back") {
        st.activeId = null;
        render();
      } else if (act === "dm-profile") {
        const login = btn.getAttribute("data-login");
        closeModal();
        if (login && CTX.openProfile) CTX.openProfile(login);
      }
    };

    (async () => {
      await loadConversations(false);
      if (!alive) return;
      if (initialPeerLogin) {
        const target = cleanHandle(initialPeerLogin).toLowerCase();
        const existing = st.conversations.find((c) => loginOf(c.peer).toLowerCase() === target);
        if (existing) {
          st.activeId = existing.id;
          await loadMessages(existing.id, false);
        } else {
          await startDmWith(target);
        }
      } else if (st.conversations.length && global.innerWidth > 740) {
        st.activeId = st.conversations[0].id;
        await loadMessages(st.activeId, false);
      }
      pollTimer = setInterval(() => {
        if (!alive) return;
        if (st.activeId) loadMessages(st.activeId, true);
      }, 6000);
    })();
  }

  /* =====================================================================
   * 5. OPPORTUNITIES BOARD: openOpportunitiesModal()
   * ===================================================================== */
  function openOpportunitiesModal(initialFilter) {
    let alive = true;
    const box = openModalShell({
      wide: true,
      onClose: () => { alive = false; },
    });

    const wantSec = String(initialFilter || "").toLowerCase() === "security";
    const st = {
      kind: wantSec ? "security" : "",
      q: "",
      loading: true,
      error: "",
      items: [],
      showCreate: false,
      creating: false,
      form: { kind: "bounty", title: "", project_slug: "", compensation: "", skills: "", external_url: "", body: "" },
      applyNotes: {},
      noteOpen: new Set(),
      applying: new Set(),
    };

    function kindChipClass(k) {
      const x = String(k || "").toLowerCase();
      if (x === "bounty") return "chip y";
      if (x === "job") return "chip g";
      if (x === "gig") return "chip i";
      return "chip";
    }

    function render() {
      if (!alive) return;
      const kinds = [
        ["", "All"],
        ["bounty", "Bounty"],
        ["security", "🛡 Security / Vuln"],
        ["job", "Job"],
        ["gig", "Gig"],
        ["collab", "Collab"],
      ];

      let h = '<div class="oaw-soc-modal-head">';
      h += '<h3>Opportunities <span class="chip">Jobs · Bounties · 🛡 Security · Gigs</span></h3>';
      h += `<button type="button" class="btn sm primary" data-sact="opp-toggle-create">${st.showCreate ? "Close Form" : "+ Post Opportunity"}</button>`;
      h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += '<div class="oaw-soc-modal-body">';

      if (st.showCreate) {
        h += '<form class="oaw-soc-form" data-sform="opp-create">';
        h += '<div class="oaw-soc-label">Post a New Opportunity</div>';
        h += '<div class="oaw-soc-form-grid">';
        h += '<div class="fld"><label>Kind</label><select class="oaw-soc-select" name="f_kind">';
        for (const [k, lbl] of kinds.slice(1).filter(([k]) => k !== "security")) {
          h += `<option value="${esc(k)}"${st.form.kind === k ? " selected" : ""}>${esc(lbl)}</option>`;
        }
        h += "</select></div>";
        h += `<div class="fld"><label>Space Slug (optional)</label><input type="text" class="oaw-soc-input" name="f_project_slug" value="${esc(st.form.project_slug)}" placeholder="e.g. occupysaas, openaw"></div>`;
        h += "</div>";
        h += `<div class="fld"><label>Title</label><input type="text" class="oaw-soc-input" name="f_title" value="${esc(st.form.title)}" placeholder="e.g. Ship OAuth2 PKCE adapter for ZeroAuthy" required></div>`;
        h += '<div class="oaw-soc-form-grid">';
        h += `<div class="fld"><label>Compensation / Terms</label><input type="text" class="oaw-soc-input" name="f_compensation" value="${esc(st.form.compensation)}" placeholder="e.g. $500 USDC · Maintainer Grant · Equity"></div>`;
        h += `<div class="fld"><label>Skills (comma-separated)</label><input type="text" class="oaw-soc-input" name="f_skills" value="${esc(st.form.skills)}" placeholder="e.g. TypeScript, Rust, SQLite"></div>`;
        h += "</div>";
        h += `<div class="fld"><label>External URL (optional)</label><input type="url" class="oaw-soc-input" name="f_external_url" value="${esc(st.form.external_url)}" placeholder="https://github.com/…"></div>`;
        h += `<div class="fld"><label>Details &amp; Acceptance Criteria</label><textarea class="oaw-soc-textarea" name="f_body" placeholder="Scope, deliverables, links, timeline…">${esc(st.form.body)}</textarea></div>`;
        h += '<div class="oaw-soc-bar"><span class="sp"></span>';
        h += '<button type="button" class="btn sm" data-sact="opp-toggle-create">Cancel</button>';
        h += `<button type="submit" class="btn sm primary"${st.creating ? " disabled" : ""}>${st.creating ? "Publishing…" : "Publish Opportunity"}</button>`;
        h += "</div></form>";
      }

      // Filter bar
      h += '<div class="oaw-soc-bar" style="justify-content:space-between">';
      h += '<div class="oaw-soc-bar">';
      for (const [k, lbl] of kinds) {
        h += `<button type="button" class="oaw-soc-pill${st.kind === k ? " on" : ""}" data-sact="opp-kind" data-kind="${esc(k)}">${esc(lbl)}</button>`;
      }
      h += "</div>";
      h += '<form class="oaw-soc-bar" data-sform="opp-search" style="flex:1;max-width:280px">';
      h += `<input type="search" class="oaw-soc-input" name="q" value="${esc(st.q)}" placeholder="Filter by title or skill…" style="padding:5px 9px;font-size:12.5px">`;
      h += '<button type="submit" class="btn sm">Search</button>';
      h += "</form></div>";

      if (st.error) {
        h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        h += '<div class="oaw-soc-empty">Loading opportunities…</div>';
      } else if (!st.items.length) {
        h += '<div class="oaw-soc-empty">No matching opportunities found. Post the first bounty, gig, or collaboration above!</div>';
      } else {
        h += '<div class="oaw-opp-list">';
        for (const o of st.items) {
          const id = String(o.id || "");
          const skills = Array.isArray(o.skills) ? o.skills : [];
          const ext = safeUrl(o.external_url);
          const applicants = Number(o.applicant_count || 0);
          const applied = !!o.applied;
          const busy = st.applying.has(id);
          const showNote = st.noteOpen.has(id);

          h += '<article class="oaw-soc-card">';
          h += '<div class="oaw-soc-meta">';
          h += `<span class="${kindChipClass(o.kind)}">${esc(o.kind || "collab")}</span>`;
          if (o.compensation) h += `<span class="chip g">${esc(o.compensation)}</span>`;
          if (o.project_slug) {
            h += `<button type="button" class="chip y" style="cursor:pointer" data-sact="opp-space" data-slug="${esc(o.project_slug)}">s/${esc(o.project_slug)}</button>`;
          }
          h += `<span class="chip">${applicants} ${applicants === 1 ? "applicant" : "applicants"}</span>`;
          h += `<span class="oaw-soc-time" style="margin-left:auto">${esc(ago(o.created_at))}</span>`;
          h += "</div>";

          h += `<div class="oaw-soc-card-title">${esc(o.title || "Untitled Opportunity")}</div>`;
          if (o.author_login) {
            h += `<div class="oaw-soc-meta">Posted by <button type="button" class="oaw-soc-handle" data-sact="opp-profile" data-login="${esc(o.author_login)}">@${esc(o.author_login)}</button></div>`;
          }
          if (o.body) {
            h += `<div class="oaw-soc-card-body">${renderMd(o.body)}</div>`;
          }
          if (skills.length) {
            h += '<div class="oaw-soc-bar">';
            for (const sk of skills.slice(0, 10)) {
              h += `<span class="chip i">${esc(sk)}</span>`;
            }
            h += "</div>";
          }

          h += '<div class="oaw-apply-row">';
          if (applied) {
            h += '<span class="chip g">✓ Applied with openAW Profile</span>';
          } else {
            if (showNote) {
              h += `<input type="text" class="oaw-soc-input oaw-apply-note" data-opp-note="${esc(id)}" value="${esc(st.applyNotes[id] || "")}" placeholder="Optional note (your openAW profile is attached automatically)…">`;
            }
            h += `<button type="button" class="btn sm primary" data-sact="opp-apply" data-id="${esc(id)}"${busy ? " disabled" : ""}>${busy ? "Applying…" : "⚡ Apply with openAW Profile"}</button>`;
            if (!showNote) {
              h += `<button type="button" class="btn sm" data-sact="opp-note-toggle" data-id="${esc(id)}">+ Add Note</button>`;
            }
          }
          if (ext) {
            h += `<a class="btn sm" href="${esc(ext)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;margin-left:auto">External Link ↗</a>`;
          }
          h += "</div></article>";
        }
        h += "</div>";
      }

      h += "</div>";
      box.innerHTML = h;
    }

    async function load() {
      st.loading = true;
      st.error = "";
      render();
      try {
        const qs = new URLSearchParams();
        if (st.kind === "security") {
          qs.set("kind", "bounty");
          qs.set("project", "aitherium-security");
        } else if (st.kind) {
          qs.set("kind", st.kind);
        }
        if (st.q.trim()) qs.set("q", st.q.trim());
        const res = await apiFetch("GET", `/api/opportunities?${qs.toString()}`);
        if (!alive) return;
        st.items = Array.isArray(res && res.opportunities) ? res.opportunities : [];
        st.loading = false;
        render();
      } catch (e) {
        if (!alive) return;
        st.loading = false;
        st.error = (e && e.message) || "Failed to load opportunities";
        render();
      }
    }

    box.oninput = (e) => {
      const t = e.target;
      if (!t) return;
      const noteId = t.getAttribute("data-opp-note");
      if (noteId) {
        st.applyNotes[noteId] = t.value;
        return;
      }
      if (t.name === "q") st.q = t.value;
      else if (t.name && t.name.startsWith("f_")) st.form[t.name.slice(2)] = t.value;
    };

    box.onchange = (e) => {
      const t = e.target;
      if (t && t.name && t.name.startsWith("f_")) st.form[t.name.slice(2)] = t.value;
    };

    box.onsubmit = async (e) => {
      const form = e.target.closest("[data-sform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-sform");
      if (ft === "opp-search") {
        load();
        return;
      }
      if (ft === "opp-create") {
        if (!requireSignIn("posting an opportunity")) return;
        const title = String(st.form.title || "").trim();
        if (!title) {
          toast("Enter a title");
          return;
        }
        const ext = String(st.form.external_url || "").trim();
        if (ext && !safeUrl(ext)) {
          toast("External URL must start with https:// or http://");
          return;
        }
        const skills = String(st.form.skills || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        st.creating = true;
        render();
        try {
          await apiFetch("POST", "/api/opportunities", {
            kind: st.form.kind || "bounty",
            title,
            body: String(st.form.body || "").trim(),
            project_slug: String(st.form.project_slug || "").trim(),
            compensation: String(st.form.compensation || "").trim(),
            skills,
            external_url: ext,
          });
          if (!alive) return;
          st.form = { kind: "bounty", title: "", project_slug: "", compensation: "", skills: "", external_url: "", body: "" };
          st.showCreate = false;
          st.creating = false;
          toast("Opportunity published");
          load();
        } catch (err) {
          if (!alive) return;
          st.creating = false;
          render();
          errToast(err);
        }
      }
    };

    box.onclick = async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") closeModal();
      else if (act === "opp-toggle-create") {
        if (!st.showCreate && !requireSignIn("posting an opportunity")) return;
        st.showCreate = !st.showCreate;
        render();
      } else if (act === "opp-kind") {
        st.kind = btn.getAttribute("data-kind") || "";
        load();
      } else if (act === "opp-space") {
        const slug = btn.getAttribute("data-slug");
        closeModal();
        if (slug && CTX.openSpace) CTX.openSpace(slug);
      } else if (act === "opp-profile") {
        const login = btn.getAttribute("data-login");
        closeModal();
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "opp-note-toggle") {
        const id = btn.getAttribute("data-id");
        st.noteOpen.add(id);
        render();
        const inp = box.querySelector(`[data-opp-note="${CSS.escape(id)}"]`);
        if (inp) inp.focus();
      } else if (act === "opp-apply") {
        if (!requireSignIn("applying to opportunities")) return;
        const id = btn.getAttribute("data-id");
        const opp = st.items.find((x) => String(x.id) === String(id));
        if (!opp || st.applying.has(id)) return;
        st.applying.add(id);
        render();
        try {
          await apiFetch("POST", `/api/opportunities/${encodeURIComponent(id)}/apply`, {
            note: String(st.applyNotes[id] || "").trim(),
          });
          if (!alive) return;
          opp.applied = true;
          opp.applicant_count = Number(opp.applicant_count || 0) + 1;
          st.noteOpen.delete(id);
          toast("Applied with your openAW profile!");
        } catch (err) {
          errToast(err);
        } finally {
          st.applying.delete(id);
          render();
        }
      }
    };

    load();
  }

  /* =====================================================================
   * 6. WORLD EVENTS & RSVPs MODAL: openEventsModal(projectSlug)
   * ===================================================================== */
  function formatEventDateParts(iso) {
    const ts = Date.parse(iso || "");
    if (!Number.isFinite(ts)) return { mon: "TBD", day: "--", time: "", dateKey: "" };
    const d = new Date(ts);
    const mon = d.toLocaleDateString([], { month: "short" }).toUpperCase();
    const day = String(d.getDate()).padStart(2, "0");
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${day}`;
    return { mon, day, time, dateKey };
  }

  function shiftCalendarMonth(ym, delta) {
    const [yStr, mStr] = String(ym || "2026-12").split("-");
    const d = new Date(Number(yStr) || 2026, (Number(mStr) || 12) - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function openEventsModal(projectSlug) {
    let alive = true;
    const box = openModalShell({
      wide: true,
      onClose: () => { alive = false; },
    });

    const initialSlug = String(projectSlug || "").trim();
    const now = new Date();
    const defaultMonth = now.getFullYear() === 2026 && now.getMonth() === 11
      ? "2026-12"
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const st = {
      scopeSlug: initialSlug,
      view: "grid",
      month: defaultMonth,
      selectedDay: "",
      loading: true,
      error: "",
      events: [],
      showCreate: false,
      creating: false,
      rsvping: new Set(),
      form: {
        title: "",
        project_slug: initialSlug,
        starts_at: "",
        ends_at: "",
        location_url: "",
        description: "",
      },
    };

    function render() {
      if (!alive) return;
      let h = '<div class="oaw-soc-modal-head">';
      h += `<h3>World Calendar ${st.scopeSlug ? `<span class="chip y">s/${esc(st.scopeSlug)}</span>` : '<span class="chip">All Worlds</span>'}</h3>`;
      h += '<div class="oaw-ev-viewtabs" role="group" aria-label="Calendar view">';
      h += `<button type="button" class="btn sm${st.view === "grid" ? " primary" : ""}" data-sact="ev-view" data-view="grid">Month Grid</button>`;
      h += `<button type="button" class="btn sm${st.view === "list" ? " primary" : ""}" data-sact="ev-view" data-view="list">List</button>`;
      h += "</div>";
      if (initialSlug) {
        h += `<button type="button" class="btn sm" data-sact="ev-toggle-scope">${st.scopeSlug ? "Show All Worlds" : "Only s/" + esc(initialSlug)}</button>`;
      }
      h += `<button type="button" class="btn sm primary" data-sact="ev-toggle-create">${st.showCreate ? "Close Form" : "+ Create Event"}</button>`;
      h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += '<div class="oaw-soc-modal-body">';
      h += '<div class="oaw-ev-nixmas-bar">';
      h += '<span><strong>25 Days of Nixmas</strong> · Dec 7 – Jan 1 Launch Countdown</span>';
      h += '<a class="btn sm" href="/nixmas">Open Interactive Advent Calendar →</a>';
      h += "</div>";

      if (st.showCreate) {
        h += '<form class="oaw-soc-form" data-sform="ev-create">';
        h += '<div class="oaw-soc-label">Create a World Event</div>';
        h += '<div class="oaw-soc-form-grid">';
        h += `<div class="fld"><label>Event Title</label><input type="text" class="oaw-soc-input" name="e_title" value="${esc(st.form.title)}" placeholder="e.g. Weekly Builder Demo &amp; Office Hours" required></div>`;
        h += `<div class="fld"><label>Space Slug (optional)</label><input type="text" class="oaw-soc-input" name="e_project_slug" value="${esc(st.form.project_slug)}" placeholder="e.g. openaw, occupysaas"></div>`;
        h += "</div>";
        h += '<div class="oaw-soc-form-grid">';
        h += `<div class="fld"><label>Starts At</label><input type="datetime-local" class="oaw-soc-input" name="e_starts_at" value="${esc(st.form.starts_at)}" required></div>`;
        h += `<div class="fld"><label>Ends At (optional)</label><input type="datetime-local" class="oaw-soc-input" name="e_ends_at" value="${esc(st.form.ends_at)}"></div>`;
        h += "</div>";
        h += `<div class="fld"><label>Location / Join URL (optional)</label><input type="text" class="oaw-soc-input" name="e_location_url" value="${esc(st.form.location_url)}" placeholder="https://… or Discord voice channel"></div>`;
        h += `<div class="fld"><label>Description</label><textarea class="oaw-soc-textarea" name="e_description" placeholder="Agenda, speakers, links…">${esc(st.form.description)}</textarea></div>`;
        h += '<div class="oaw-soc-bar"><span class="sp"></span>';
        h += '<button type="button" class="btn sm" data-sact="ev-toggle-create">Cancel</button>';
        h += `<button type="submit" class="btn sm primary"${st.creating ? " disabled" : ""}>${st.creating ? "Creating…" : "Create Event"}</button>`;
        h += "</div></form>";
      }

      if (st.error) {
        h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        h += '<div class="oaw-soc-empty">Loading calendar events…</div>';
      } else {
        const byDay = new Map();
        for (const ev of st.events) {
          const dp = formatEventDateParts(ev.starts_at);
          if (!dp.dateKey) continue;
          if (!byDay.has(dp.dateKey)) byDay.set(dp.dateKey, []);
          byDay.get(dp.dateKey).push(ev);
        }

        let visibleEvents = st.events;
        if (st.view === "grid") {
          const [yStr, mStr] = st.month.split("-");
          const year = Number(yStr) || 2026;
          const monthIdx = (Number(mStr) || 12) - 1;
          const monthStart = new Date(year, monthIdx, 1);
          const monthLabel = monthStart.toLocaleDateString([], { month: "long", year: "numeric" });
          const firstWeekday = monthStart.getDay();
          const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
          const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

          h += '<div class="oaw-cal-wrap">';
          h += '<div class="oaw-cal-nav">';
          h += '<button type="button" class="btn sm" data-sact="ev-month" data-delta="-1">← Prev</button>';
          h += `<div class="oaw-cal-title">${esc(monthLabel)}</div>`;
          h += '<div style="display:flex;gap:6px;align-items:center">';
          if (st.selectedDay) {
            h += '<button type="button" class="btn sm" data-sact="ev-clear-day">All Month</button>';
          }
          h += '<button type="button" class="btn sm" data-sact="ev-month" data-delta="1">Next →</button>';
          h += "</div></div>";

          h += '<div class="oaw-cal-grid">';
          for (const wd of ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]) {
            h += `<div class="oaw-cal-wd">${wd}</div>`;
          }
          for (let i = 0; i < firstWeekday; i++) {
            h += '<div class="oaw-cal-cell empty"></div>';
          }
          for (let d = 1; d <= daysInMonth; d++) {
            const key = `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const dayEvents = byDay.get(key) || [];
            const isSelected = st.selectedDay === key;
            const isToday = todayKey === key;
            const hasNixmas = dayEvents.some((x) => x.source === "nixmas-2026");
            h += `<button type="button" class="oaw-cal-cell${dayEvents.length ? " has-ev" : ""}${isSelected ? " selected" : ""}${isToday ? " today" : ""}${hasNixmas ? " nixmas" : ""}" data-sact="ev-select-day" data-day="${esc(key)}">`;
            h += `<span class="oaw-cal-num">${d}</span>`;
            if (dayEvents.length) {
              h += '<div class="oaw-cal-dots">';
              for (let j = 0; j < Math.min(2, dayEvents.length); j++) {
                h += `<span class="oaw-cal-chip">${esc(dayEvents[j].title || "Event")}</span>`;
              }
              if (dayEvents.length > 2) {
                h += `<span class="oaw-cal-more">+${dayEvents.length - 2} more</span>`;
              }
              h += "</div>";
            }
            h += "</button>";
          }
          h += "</div></div>";

          visibleEvents = st.selectedDay
            ? (byDay.get(st.selectedDay) || [])
            : st.events.filter((ev) => formatEventDateParts(ev.starts_at).dateKey.startsWith(st.month));
        }

        if (!visibleEvents.length) {
          h += st.selectedDay
            ? `<div class="oaw-soc-empty">No events on ${esc(st.selectedDay)}. Click "+ Create Event" to schedule one for this world.</div>`
            : '<div class="oaw-soc-empty">No events scheduled in this view yet. Create the first one above!</div>';
        } else {
          h += '<div class="oaw-ev-list">';
          for (const ev of visibleEvents) {
            const id = String(ev.id || "");
            const dp = formatEventDateParts(ev.starts_at);
            const locUrl = safeUrl(ev.location_url);
            const going = Number(ev.going_count || 0);
            const interested = Number(ev.interested_count || 0);
            const rsvp = String(ev.my_rsvp || "");
            const busy = st.rsvping.has(id);
            const isSyntheticNixmas = Boolean(ev._nixmas_virtual);

            h += '<article class="oaw-soc-card oaw-ev-card">';
            h += '<div class="oaw-ev-date">';
            h += `<span class="oaw-ev-mon">${esc(dp.mon)}</span>`;
            h += `<span class="oaw-ev-day">${esc(dp.day)}</span>`;
            h += `<span class="oaw-ev-tm">${esc(dp.time)}</span>`;
            h += "</div>";

            h += '<div style="min-width:0;display:grid;gap:6px">';
            h += '<div class="oaw-soc-meta">';
            if (ev.source === "nixmas-2026") {
              h += `<span class="chip b">Nixmas${ev._nixmas_day ? ` Day ${ev._nixmas_day}` : ""}</span>`;
            }
            if (ev.project_slug) {
              h += `<button type="button" class="chip y" style="cursor:pointer" data-sact="ev-space" data-slug="${esc(ev.project_slug)}">s/${esc(ev.project_slug)}</button>`;
            }
            if (!isSyntheticNixmas) {
              h += `<span class="chip g">${going} going</span>`;
              h += `<span class="chip">${interested} interested</span>`;
            }
            h += "</div>";
            h += `<div class="oaw-soc-card-title">${esc(ev.title || "Untitled Event")}</div>`;
            if (ev.description) {
              h += `<div class="oaw-soc-card-body">${renderMd(ev.description)}</div>`;
            }
            if (locUrl) {
              h += `<a class="oaw-feed-link" href="${esc(locUrl)}" target="_blank" rel="noopener noreferrer">📍 Join / Open ↗</a>`;
            } else if (ev.location_url) {
              h += `<div class="oaw-soc-meta">📍 ${esc(ev.location_url)}</div>`;
            }

            h += '<div class="oaw-soc-bar" style="padding-top:2px">';
            if (!isSyntheticNixmas) {
              h += `<button type="button" class="btn sm oaw-soc-ok${rsvp === "going" ? " on" : ""}" data-sact="ev-rsvp" data-id="${esc(id)}" data-status="${rsvp === "going" ? "none" : "going"}"${busy ? " disabled" : ""}>${rsvp === "going" ? "✓ Going" : "Going"}</button>`;
              h += `<button type="button" class="btn sm${rsvp === "interested" ? " primary" : ""}" data-sact="ev-rsvp" data-id="${esc(id)}" data-status="${rsvp === "interested" ? "none" : "interested"}"${busy ? " disabled" : ""}>${rsvp === "interested" ? "★ Interested" : "Interested"}</button>`;
              h += `<a class="btn sm" href="/api/events/${encodeURIComponent(id)}/ics" download style="text-decoration:none;margin-left:auto">↓ .ics</a>`;
            } else {
              h += `<a class="btn sm primary" href="/nixmas${ev._nixmas_day ? `/day/${ev._nixmas_day}` : ""}" style="text-decoration:none">Open in Nixmas →</a>`;
              h += '<a class="btn sm" href="/api/nixmas/calendar.ics" download style="text-decoration:none;margin-left:auto">↓ .ics</a>';
            }
            h += "</div></div></article>";
          }
          h += "</div>";
        }
      }

      h += "</div>";
      box.innerHTML = h;
    }

    async function load() {
      st.loading = true;
      st.error = "";
      render();
      try {
        const qs = st.scopeSlug ? `?project=${encodeURIComponent(st.scopeSlug)}` : "";
        const [evRes, nixRes] = await Promise.all([
          apiFetch("GET", `/api/events${qs ? (qs + "&upcoming=1") : "?upcoming=1"}`),
          apiFetch("GET", "/api/nixmas").catch(() => null),
        ]);
        if (!alive) return;
        const dbEvents = Array.isArray(evRes && evRes.events) ? evRes.events : [];
        const seenExt = new Set(
          dbEvents
            .filter((e) => e && e.source === "nixmas-2026" && e.external_id)
            .map((e) => String(e.external_id))
        );
        const merged = [...dbEvents];
        if (nixRes && Array.isArray(nixRes.days)) {
          for (const d of nixRes.days) {
            const slugMatch = !st.scopeSlug || String(d.project_slug || "").toLowerCase() === st.scopeSlug.toLowerCase();
            if (!slugMatch || seenExt.has(d.external_id)) continue;
            merged.push({
              id: d.event_id || `nixmas-${d.day}`,
              _nixmas_virtual: !d.event_id,
              _nixmas_day: d.day,
              source: "nixmas-2026",
              external_id: d.external_id,
              project_slug: d.project_slug || "",
              title: !d.unlocked ? `Nixmas Day ${d.day} (${d.category}) — Unlocks ${d.date_label}` : `Nixmas Day ${d.day}: ${d.title}`,
              description: !d.unlocked ? d.teaser : d.description,
              starts_at: d.starts_at,
              ends_at: d.ends_at,
              location_url: !d.unlocked ? `/nixmas/day/${d.day}` : (d.location_url || `/nixmas/day/${d.day}`),
              going_count: d.going_count || 0,
              interested_count: d.interested_count || 0,
              my_rsvp: d.my_rsvp || "",
            });
          }
        }
        merged.sort((a, b) => Date.parse(a.starts_at || "") - Date.parse(b.starts_at || ""));
        st.events = merged;
        st.loading = false;
        render();
      } catch (e) {
        if (!alive) return;
        st.loading = false;
        st.error = (e && e.message) || "Failed to load events";
        render();
      }
    }

    box.oninput = (e) => {
      const t = e.target;
      if (t && t.name && t.name.startsWith("e_")) st.form[t.name.slice(2)] = t.value;
    };

    box.onsubmit = async (e) => {
      const form = e.target.closest('[data-sform="ev-create"]');
      if (!form) return;
      e.preventDefault();
      if (!requireSignIn("creating an event")) return;
      const title = String(st.form.title || "").trim();
      if (!title || !st.form.starts_at) {
        toast("Title and start time are required");
        return;
      }
      const startsIso = new Date(st.form.starts_at).toISOString();
      const endsIso = st.form.ends_at ? new Date(st.form.ends_at).toISOString() : "";
      st.creating = true;
      render();
      try {
        await apiFetch("POST", "/api/events", {
          title,
          description: String(st.form.description || "").trim(),
          project_slug: String(st.form.project_slug || "").trim(),
          starts_at: startsIso,
          ends_at: endsIso,
          location_url: String(st.form.location_url || "").trim(),
        });
        if (!alive) return;
        st.form = { title: "", project_slug: st.scopeSlug, starts_at: "", ends_at: "", location_url: "", description: "" };
        st.showCreate = false;
        st.creating = false;
        toast("Event created");
        load();
      } catch (err) {
        if (!alive) return;
        st.creating = false;
        render();
        errToast(err);
      }
    };

    box.onclick = async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") closeModal();
      else if (act === "ev-view") {
        const view = btn.getAttribute("data-view");
        if (view === "grid" || view === "list") {
          st.view = view;
          render();
        }
      } else if (act === "ev-month") {
        const delta = Number(btn.getAttribute("data-delta") || "0");
        st.month = shiftCalendarMonth(st.month, delta);
        st.selectedDay = "";
        render();
      } else if (act === "ev-select-day") {
        const day = btn.getAttribute("data-day") || "";
        st.selectedDay = st.selectedDay === day ? "" : day;
        render();
      } else if (act === "ev-clear-day") {
        st.selectedDay = "";
        render();
      } else if (act === "ev-toggle-create") {
        if (!st.showCreate && !requireSignIn("creating an event")) return;
        st.showCreate = !st.showCreate;
        render();
      } else if (act === "ev-toggle-scope") {
        st.scopeSlug = st.scopeSlug ? "" : initialSlug;
        load();
      } else if (act === "ev-space") {
        const slug = btn.getAttribute("data-slug");
        closeModal();
        if (slug && CTX.openSpace) CTX.openSpace(slug);
      } else if (act === "ev-rsvp") {
        if (!requireSignIn("RSVP to events")) return;
        const id = btn.getAttribute("data-id");
        const status = btn.getAttribute("data-status") || "going";
        const ev = st.events.find((x) => String(x.id) === String(id));
        if (!ev || st.rsvping.has(id)) return;
        const prev = String(ev.my_rsvp || "");
        st.rsvping.add(id);
        render();
        try {
          const res = await apiFetch("POST", `/api/events/${encodeURIComponent(id)}/rsvp`, { status });
          if (!alive) return;
          if (res && res.going_count != null) ev.going_count = Number(res.going_count);
          else {
            if (prev === "going") ev.going_count = Math.max(0, Number(ev.going_count || 0) - 1);
            if (status === "going") ev.going_count = Number(ev.going_count || 0) + 1;
          }
          if (res && res.interested_count != null) ev.interested_count = Number(res.interested_count);
          else {
            if (prev === "interested") ev.interested_count = Math.max(0, Number(ev.interested_count || 0) - 1);
            if (status === "interested") ev.interested_count = Number(ev.interested_count || 0) + 1;
          }
          ev.my_rsvp = status === "none" ? "" : status;
          toast(status === "none" ? "RSVP cleared" : `Marked as ${status}`);
        } catch (err) {
          errToast(err);
        } finally {
          st.rsvping.delete(id);
          render();
        }
      }
    };

    load();
  }

  /* =====================================================================
   * 7. SPACE MODERATION QUEUE: openModQueueModal(projectSlug)
   * ===================================================================== */
  function openModQueueModal(projectSlug) {
    if (!projectSlug) return;
    if (!requireSignIn("moderation queue")) return;
    let alive = true;
    const box = openModalShell({
      wide: false,
      onClose: () => { alive = false; },
    });

    const slug = String(projectSlug).trim();
    const st = { loading: true, error: "", reports: [], busy: new Set() };

    function render() {
      if (!alive) return;
      let h = '<div class="oaw-soc-modal-head">';
      h += `<h3>Moderation Queue <span class="chip y">s/${esc(slug)}</span></h3>`;
      h += '<button type="button" class="btn sm" data-sact="mod-refresh" title="Refresh">↻</button>';
      h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += '<div class="oaw-soc-modal-body">';
      if (st.error) {
        h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        h += '<div class="oaw-soc-empty">Loading moderation queue…</div>';
      } else if (!st.reports.length) {
        h += `<div class="oaw-soc-empty">Queue is clear — no open reports in s/${esc(slug)}.</div>`;
      } else {
        h += '<div class="oaw-mod-list">';
        for (const r of st.reports) {
          const id = String(r.id || "");
          const reporter = String(r.reporter_login || loginOf(r.reporter) || "member");
          const preview = String(r.target_preview || r.message_body || r.thread_title || r.body || "");
          const targetKind = r.message_id ? "Message" : r.thread_id ? "Thread" : "Content";
          const status = String(r.status || "open");
          const isBusy = st.busy.has(id);

          h += '<article class="oaw-soc-card">';
          h += '<div class="oaw-soc-meta">';
          h += `<span class="chip r">${esc(targetKind)} Report</span>`;
          if (status && status !== "open") h += `<span class="chip">${esc(status)}</span>`;
          h += `<span>by <button type="button" class="oaw-soc-handle" data-sact="mod-profile" data-login="${esc(reporter)}">@${esc(reporter)}</button></span>`;
          h += `<span class="oaw-soc-time" style="margin-left:auto">${esc(ago(r.created_at))}</span>`;
          h += "</div>";
          h += `<div class="oaw-soc-card-title">${esc(r.reason || "Reported content")}</div>`;
          if (preview) {
            h += `<div class="oaw-soc-card-body" style="border-left:2px solid var(--soc-line);padding-left:10px">${esc(preview.slice(0, 320))}</div>`;
          }
          h += '<div class="oaw-soc-bar">';
          h += `<button type="button" class="btn sm" data-sact="mod-resolve" data-id="${esc(id)}" data-action="dismiss"${isBusy ? " disabled" : ""}>Dismiss</button>`;
          h += `<button type="button" class="btn sm oaw-soc-danger" data-sact="mod-resolve" data-id="${esc(id)}" data-action="remove"${isBusy ? " disabled" : ""}>Remove Content</button>`;
          h += "</div></article>";
        }
        h += "</div>";
      }
      h += "</div>";
      box.innerHTML = h;
    }

    async function load() {
      st.loading = true;
      st.error = "";
      render();
      try {
        const res = await apiFetch("GET", `/api/projects/${encodeURIComponent(slug)}/modqueue`);
        if (!alive) return;
        st.reports = Array.isArray(res && res.reports) ? res.reports : [];
        st.loading = false;
        render();
      } catch (e) {
        if (!alive) return;
        st.loading = false;
        st.error =
          e && (e.status === 403 || e.status === 401)
            ? "Space lead or site admin permission is required to view the moderation queue."
            : (e && e.message) || "Could not load moderation queue";
        render();
      }
    }

    box.onclick = async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") closeModal();
      else if (act === "mod-refresh") load();
      else if (act === "mod-profile") {
        const login = btn.getAttribute("data-login");
        closeModal();
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "mod-resolve") {
        const id = btn.getAttribute("data-id");
        const action = btn.getAttribute("data-action") === "remove" ? "remove" : "dismiss";
        if (st.busy.has(id)) return;
        st.busy.add(id);
        render();
        try {
          await apiFetch(
            "POST",
            `/api/projects/${encodeURIComponent(slug)}/modqueue/${encodeURIComponent(id)}/resolve`,
            { action }
          );
          if (!alive) return;
          st.reports = st.reports.filter((r) => String(r.id) !== String(id));
          toast(action === "remove" ? "Content removed & report resolved" : "Report dismissed");
        } catch (err) {
          errToast(err);
        } finally {
          st.busy.delete(id);
          render();
        }
      }
    };

    load();
  }

  /* =====================================================================
   * 8. PROFILE SOCIAL BAR & ENDORSEMENTS: mountProfileSocialBar(profile, el)
   * ===================================================================== */
  function mountProfileSocialBar(profile, containerEl) {
    if (!containerEl || !profile) return;
    const login = cleanHandle(typeof profile === "string" ? profile : profile.login || "");
    if (!login) return;

    const ctrl = claimContainer(containerEl);
    const me = getMe();
    const isSelf = !!(me && String(me.login || "").toLowerCase() === login.toLowerCase());
    const suggestedSkills = Array.from(
      new Set(
        []
          .concat(Array.isArray(profile.skills) ? profile.skills : [])
          .concat(Array.isArray(profile.languages) ? profile.languages : [])
          .filter(Boolean)
          .slice(0, 8)
      )
    );

    const st = {
      loading: true,
      followersCount: 0,
      followingCount: 0,
      isFollowing: false,
      isMutual: false,
      followBusy: false,
      endorsements: [],
      showEndorse: false,
      endorseBusy: false,
      skill: "",
      note: "",
      spaceSlug: "",
    };

    function render() {
      if (!ctrl.active) return;
      let h = '<div class="oaw-prof-bar">';
      h += '<div class="oaw-prof-top">';
      h += '<div class="oaw-prof-counts">';
      h += `<span><b>${st.followersCount}</b> ${st.followersCount === 1 ? "follower" : "followers"}</span>`;
      h += `<span><b>${st.followingCount}</b> following</span>`;
      if (st.isMutual && !isSelf) {
        h += '<span class="chip g">Mutual ✓</span>';
      }
      h += "</div>";

      h += '<div class="oaw-prof-acts">';
      if (!isSelf) {
        const followLabel = st.isMutual ? "Mutual ✓" : st.isFollowing ? "Following ✓" : "+ Follow";
        const followCls = st.isFollowing ? "btn sm oaw-soc-ok" : "btn sm primary";
        h += `<button type="button" class="${followCls}" data-sact="prof-follow"${st.followBusy ? " disabled" : ""} title="${st.isFollowing ? "Click to unfollow" : "Follow @" + esc(login)}">${esc(followLabel)}</button>`;
        h += `<button type="button" class="btn sm" data-sact="prof-dm">✉ Message</button>`;
      }
      h += `<button type="button" class="btn sm" data-sact="prof-copy-link">⧉ Copy /u/${esc(login)}</button>`;
      h += "</div></div>";

      // Proof-of-Work Endorsements section
      h += '<div class="oaw-endorse-sec">';
      h += '<div class="oaw-soc-bar" style="justify-content:space-between">';
      h += `<span class="oaw-soc-label">Proof-of-Work Endorsements (${st.endorsements.length})</span>`;
      if (!isSelf) {
        h += `<button type="button" class="btn sm" data-sact="prof-toggle-endorse">${st.showEndorse ? "Cancel" : "+ Endorse Skill"}</button>`;
      }
      h += "</div>";

      if (st.showEndorse && !isSelf) {
        h += '<form class="oaw-soc-form" data-sform="prof-endorse" style="background:var(--soc-surface)">';
        if (suggestedSkills.length) {
          h += '<div class="oaw-skill-picks">';
          for (const sk of suggestedSkills) {
            h += `<button type="button" class="oaw-skill-pick" data-sact="prof-pick-skill" data-skill="${esc(sk)}">${esc(sk)}</button>`;
          }
          h += "</div>";
        }
        h += '<div class="oaw-soc-form-grid">';
        h += `<div class="fld"><label>Skill</label><input type="text" class="oaw-soc-input" name="skill" value="${esc(st.skill)}" placeholder="e.g. Distributed Systems, Rust, Security" required></div>`;
        h += `<div class="fld"><label>Space Slug (optional)</label><input type="text" class="oaw-soc-input" name="space_slug" value="${esc(st.spaceSlug)}" placeholder="e.g. openaw, occupysaas"></div>`;
        h += "</div>";
        h += `<div class="fld"><label>Proof-of-Work Note</label><input type="text" class="oaw-soc-input" name="note" value="${esc(st.note)}" placeholder="e.g. Shipped WebSocket reconnect fix &amp; D1 migrations"></div>`;
        h += '<div class="oaw-soc-bar"><span class="sp"></span>';
        h += `<button type="submit" class="btn sm primary"${st.endorseBusy ? " disabled" : ""}>${st.endorseBusy ? "Saving…" : "Endorse @" + esc(login)}</button>`;
        h += "</div></form>";
      }

      if (st.loading) {
        h += '<div class="oaw-soc-time">Loading network &amp; endorsements…</div>';
      } else if (!st.endorsements.length) {
        h += '<div class="oaw-soc-time">No Proof-of-Work endorsements yet.</div>';
      } else {
        h += '<div class="oaw-endorse-list">';
        for (const en of st.endorsements) {
          h += '<div class="oaw-endorse-item">';
          h += '<div class="oaw-soc-meta">';
          h += `<span class="chip i">${esc(en.skill || "Skill")}</span>`;
          if (en.space_slug) {
            h += `<button type="button" class="chip y" style="cursor:pointer" data-sact="prof-space" data-slug="${esc(en.space_slug)}">s/${esc(en.space_slug)}</button>`;
          }
          if (en.endorser_login) {
            h += `<span>by <button type="button" class="oaw-soc-handle" data-sact="prof-open" data-login="${esc(en.endorser_login)}">@${esc(en.endorser_login)}</button></span>`;
          }
          h += `<span class="oaw-soc-time" style="margin-left:auto">${esc(ago(en.created_at))}</span>`;
          h += "</div>";
          if (en.note) {
            h += `<div class="oaw-endorse-note">${esc(en.note)}</div>`;
          }
          h += "</div>";
        }
        h += "</div>";
      }

      h += "</div></div>";
      containerEl.innerHTML = h;
    }

    async function load() {
      st.loading = true;
      render();
      try {
        const [net, end] = await Promise.all([
          apiFetch("GET", `/api/profiles/${encodeURIComponent(login)}/network`).catch(() => null),
          apiFetch("GET", `/api/profiles/${encodeURIComponent(login)}/endorsements`).catch(() => null),
        ]);
        if (!ctrl.active) return;
        if (net) {
          st.followersCount = Number(net.followers_count || 0);
          st.followingCount = Number(net.following_count || 0);
          st.isFollowing = !!net.is_following;
          st.isMutual = !!net.is_mutual;
        }
        if (end && Array.isArray(end.endorsements)) {
          st.endorsements = end.endorsements;
        }
        st.loading = false;
        render();
      } catch (_) {
        if (!ctrl.active) return;
        st.loading = false;
        render();
      }
    }

    on(ctrl, containerEl, "input", (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === "skill") st.skill = t.value;
      else if (t.name === "note") st.note = t.value;
      else if (t.name === "space_slug") st.spaceSlug = t.value;
    });

    on(ctrl, containerEl, "submit", async (e) => {
      const form = e.target.closest('[data-sform="prof-endorse"]');
      if (!form) return;
      e.preventDefault();
      if (!requireSignIn("endorsing skills")) return;
      const skill = String(st.skill || "").trim();
      if (!skill) {
        toast("Enter a skill to endorse");
        return;
      }
      st.endorseBusy = true;
      render();
      try {
        await apiFetch("POST", `/api/profiles/${encodeURIComponent(login)}/endorse`, {
          skill,
          note: String(st.note || "").trim(),
          space_slug: String(st.spaceSlug || "").trim(),
        });
        if (!ctrl.active) return;
        st.skill = "";
        st.note = "";
        st.spaceSlug = "";
        st.showEndorse = false;
        st.endorseBusy = false;
        toast(`Endorsed @${login} for ${skill}`);
        load();
      } catch (err) {
        if (!ctrl.active) return;
        st.endorseBusy = false;
        render();
        errToast(err);
      }
    });

    on(ctrl, containerEl, "click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "prof-copy-link") {
        copyText(`${originBase()}/u/${encodeURIComponent(login)}`, `Copied /u/${login}`);
      } else if (act === "prof-dm") {
        openDmsModal(login);
      } else if (act === "prof-open") {
        const target = btn.getAttribute("data-login");
        if (target && CTX.openProfile) CTX.openProfile(target);
      } else if (act === "prof-space") {
        const slug = btn.getAttribute("data-slug");
        if (slug && CTX.openSpace) CTX.openSpace(slug);
      } else if (act === "prof-toggle-endorse") {
        if (!st.showEndorse && !requireSignIn("endorsing skills")) return;
        st.showEndorse = !st.showEndorse;
        render();
      } else if (act === "prof-pick-skill") {
        st.skill = btn.getAttribute("data-skill") || "";
        render();
        const inp = containerEl.querySelector('input[name="skill"]');
        if (inp) inp.focus();
      } else if (act === "prof-follow") {
        if (!requireSignIn("following builders")) return;
        if (st.followBusy) return;
        st.followBusy = true;
        render();
        try {
          const method = st.isFollowing ? "DELETE" : "POST";
          const res = await apiFetch(method, `/api/profiles/${encodeURIComponent(login)}/follow`);
          if (!ctrl.active) return;
          if (res && res.followers_count != null) {
            st.followersCount = Number(res.followers_count);
            st.isFollowing = !!res.is_following;
            st.isMutual = !!res.is_mutual;
          } else {
            st.isFollowing = !st.isFollowing;
            st.followersCount = Math.max(0, st.followersCount + (st.isFollowing ? 1 : -1));
            if (!st.isFollowing) st.isMutual = false;
          }
          toast(st.isFollowing ? `Following @${login}` : `Unfollowed @${login}`);
        } catch (err) {
          errToast(err);
        } finally {
          st.followBusy = false;
          render();
        }
      }
    });

    load();
  }

  /* =====================================================================
   * Public API Export: window.OpenAWSocial
   * ===================================================================== */
  function init(ctx) {
    if (ctx && typeof ctx === "object") {
      CTX = Object.assign({}, CTX, ctx);
    }
    return OpenAWSocial;
  }

  const OpenAWSocial = {
    init,
    closeModal,
    mountHomeFeed,
    mountCommentTree,
    openNotificationsModal,
    refreshUnreadBadge,
    mountMessengerView,
    mountMessagingDock,
    syncDockRealtime: () => { if (_dockState && _dockState.api && typeof _dockState.api.syncRealtime === "function") _dockState.api.syncRealtime(); },
    openDockChat,
    openDmsModal,
    openOpportunitiesModal,
    openEventsModal,
    openModQueueModal,
    mountProfileSocialBar,
  };

  global.OpenAWSocial = OpenAWSocial;
})(typeof window !== "undefined" ? window : globalThis);
