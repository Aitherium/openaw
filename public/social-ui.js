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

  const NUL_OBFUSCATION_RE = /%00|&#0+(?![0-9])|&#x0+(?![0-9a-f])/i;

  function safeHttpUrl(raw) {
    const trimmed = String(raw == null ? "" : raw).trim();
    if (!trimmed || NUL_OBFUSCATION_RE.test(trimmed)) return "";
    const entDecoded = decodeUrlEntities(trimmed).replace(/[\u0000-\u001f\u007f]+/g, "").trim();
    if (!entDecoded || /\s|["']/.test(trimmed) || /\s|["']/.test(entDecoded) || NUL_OBFUSCATION_RE.test(entDecoded)) return "";
    const decoded = entDecoded.replace(/\u0020/g, "");
    if (!decoded) return "";
    if (decoded.startsWith("//") || decoded.startsWith("/\\") || decoded.startsWith("\\")) return "";
    if (/^(javascript|vbscript|data|file|blob):/i.test(decoded)) return "";
    if (decoded.startsWith("/")) {
      if (decoded.split(/[?#]/)[0].includes(":")) return "";
      return /^\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/?#[\]]*$/.test(trimmed) ? trimmed : "";
    }
    if (!/^https?:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(decoded)) return "";
    try {
      const u = new URL(decoded);
      if (u.protocol !== "https:" && u.protocol !== "http:") return "";
      if (u.username || u.password) return "";
      return trimmed;
    } catch (_) {
      return "";
    }
  }

  function safeMediaUrl(raw) {
    const trimmed = String(raw == null ? "" : raw).trim();
    if (!trimmed || NUL_OBFUSCATION_RE.test(trimmed)) return "";
    const entDecoded = decodeUrlEntities(trimmed).replace(/[\u0000-\u001f\u007f]+/g, "").trim();
    if (!entDecoded || /\s|["']/.test(trimmed) || /\s|["']/.test(entDecoded) || NUL_OBFUSCATION_RE.test(entDecoded)) return "";
    const decoded = entDecoded.replace(/\u0020/g, "");
    if (!decoded || decoded.startsWith("//") || decoded.startsWith("/\\") || decoded.startsWith("\\")) return "";
    if (/^(javascript|vbscript|data|file|blob):/i.test(decoded)) return "";
    if (/^\/api\/media\/[A-Za-z0-9_-]{4,80}$/.test(trimmed)) return trimmed;
    if (!/^https:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(decoded)) return "";
    try {
      const u = new URL(decoded);
      if (u.protocol !== "https:" || u.username || u.password) return "";
      return trimmed;
    } catch (_) {
      return "";
    }
  }

  function safeUrl(raw) {
    return safeHttpUrl(raw);
  }

  function safeImgUrl(raw) {
    return safeMediaUrl(raw);
  }

  function safeHex(raw, fallback) {
    const s = String(raw == null ? "" : raw).trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
  }

  const SPACE_FONT_STACKS = {
    system: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: '"SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
    retro: '"Courier New", Courier, monospace',
  };

  function safeSpaceFont(raw) {
    const k = String(raw || "system").trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(SPACE_FONT_STACKS, k) ? k : "system";
  }

  async function uploadMediaFile(file) {
    if (!file) throw new Error("Choose a file first");
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch("/api/media/upload", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "x-openaw-csrf": "1",
        accept: "application/json",
      },
      body: fd,
    });
    let j = null;
    try {
      j = await r.json();
    } catch (_) {
      /* empty */
    }
    if (!r.ok) {
      const msg = (j && j.error && j.error.message) || (j && j.message) || `Upload failed (${r.status})`;
      const e = new Error(msg);
      e.status = r.status;
      throw e;
    }
    return j;
  }

  const REACTION_CHOICES = [
    ["like", "👍"],
    ["love", "❤️"],
    ["laugh", "😂"],
    ["wow", "😮"],
    ["insightful", "💡"],
    ["rocket", "🚀"],
    ["+1", "+1"],
  ];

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
  function mountHomeFeed(containerEl, opts) {
    if (!containerEl) return;
    const ctrl = claimContainer(containerEl);
    const focusPostId = opts && opts.focusPostId ? String(opts.focusPostId) : "";
    const st = {
      sort: "hot",
      loading: true,
      error: "",
      items: [],
      body: "",
      visibility: "public",
      linkUrl: "",
      mediaUrl: "",
      mediaName: "",
      mediaUploading: false,
      uploadPromise: null,
      showLink: false,
      posting: false,
      voting: new Set(),
      reacting: new Set(),
      editingId: null,
      editBody: "",
      editVisibility: "public",
      openComments: new Set(focusPostId ? [focusPostId] : []),
      commentsByPost: {},
      commentsLoading: new Set(),
      commentDrafts: {},
      replyTargetByPost: {},
      commentBusy: new Set(),
      seq: 0,
    };

    function renderCommentNodes(postId, list, depth) {
      let out = "";
      const pad = Math.min(depth || 0, 4) * 16;
      for (const c of list || []) {
        const cid = String(c.id || "");
        const al = loginOf(c.author) || (c.author && c.author.login) || "";
        const an = nameOf(c.author) || al || "openaw";
        out += `<div class="oaw-fcomment" style="margin-left:${pad}px" data-comment-id="${esc(cid)}">`;
        out += `<div class="oaw-soc-meta">${avatar(al || an, 18)}<button type="button" class="oaw-soc-handle" data-sact="open-profile" data-login="${esc(al)}">@${esc(al || an)}</button><span class="oaw-soc-time">${esc(ago(c.created_at))}</span>`;
        out += `<button type="button" class="oaw-feed-act" data-sact="feed-comment-reply" data-post-id="${esc(postId)}" data-comment-id="${esc(cid)}" data-author="${esc(al || an)}">Reply</button></div>`;
        out += `<div class="oaw-fcomment-body">${renderMd(c.body || "")}</div>`;
        if (Array.isArray(c.children) && c.children.length) {
          out += renderCommentNodes(postId, c.children, (depth || 0) + 1);
        }
        out += "</div>";
      }
      return out;
    }

    async function loadPostComments(postId) {
      st.commentsLoading.add(postId);
      render();
      try {
        const res = await apiFetch("GET", `/api/feed/posts/${encodeURIComponent(postId)}/comments`);
        if (!ctrl.active) return;
        st.commentsByPost[postId] = Array.isArray(res && res.comments) ? res.comments : [];
      } catch (err) {
        errToast(err);
      } finally {
        st.commentsLoading.delete(postId);
        render();
      }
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
        html += `<button type="button" class="oaw-soc-tab${active ? " on" : ""}" data-sact="feed-sort" data-sort="${esc(k)}" aria-pressed="${active ? "true" : "false"}">${esc(label)}</button>`;
      }
      html += "</div>";
      html += `<div class="oaw-soc-bar"><button type="button" class="btn sm" data-sact="feed-refresh" title="Refresh feed">↻ Refresh</button></div>`;
      html += "</div>";

      // Compact status composer
      html += '<form class="oaw-feed-composer" data-sform="feed-post">';
      html += `<textarea id="feed-body" data-role="feed-body" name="body" rows="2" placeholder="Share a status update, launch note, or link across openAW…" aria-label="Status update">${esc(st.body)}</textarea>`;
      if (st.showLink) {
        html += `<input type="url" class="oaw-soc-input" name="link_url" value="${esc(st.linkUrl)}" placeholder="https://… optional link to attach" aria-label="Link URL">`;
      }
      if (st.mediaUrl || st.mediaUploading) {
        html += '<div class="oaw-soc-bar" style="margin-top:6px">';
        html += `<span class="chip i">${st.mediaUploading ? "Uploading media…" : "📎 " + esc(st.mediaName || st.mediaUrl)}</span>`;
        if (!st.mediaUploading) {
          html += `<button type="button" class="btn sm" data-sact="feed-clear-media">Remove Media</button>`;
        }
        html += "</div>";
      }
      html += '<div class="oaw-feed-composer-foot">';
      html += `<select class="oaw-soc-select" name="visibility" aria-label="Post audience">`;
      html += `<option value="public"${st.visibility === "public" ? " selected" : ""}>🌐 Public</option>`;
      html += `<option value="followers"${st.visibility === "followers" ? " selected" : ""}>👥 Followers</option>`;
      html += `<option value="friends"${st.visibility === "friends" ? " selected" : ""}>🤝 Friends</option>`;
      html += "</select>";
      html += `<button type="button" class="btn sm" data-sact="feed-toggle-link">${st.showLink ? "Hide Link" : "+ Link"}</button>`;
      html += `<label class="btn sm" style="cursor:pointer;display:inline-flex;align-items:center;gap:4px">🖼 Media<input type="file" data-role="feed-media" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none"></label>`;
      html += '<span class="sp"></span>';
      html += `<button id="feed-submit" data-act="publish-post" type="submit" class="btn sm primary"${st.posting ? " disabled" : ""}>${st.posting ? "Posting…" : "Post"}</button>`;
      html += "</div></form>";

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
      const me = getMe();
      const isOwnPost = kind === "post" && !!(me && authorLogin && String(me.login || "").toLowerCase() === authorLogin.toLowerCase());
      const votes = Number(it.votes != null ? it.votes : it.vote_count || 0);
      const myVote = Number(it.my_vote != null ? it.my_vote : it.voted ? 1 : 0);
      const replies = Number(it.reply_count != null ? it.reply_count : it.comment_count || 0);
      const link = safeUrl(it.link_url);
      const img = safeMediaUrl(it.media_url);
      const tags = Array.isArray(it.tags) ? it.tags : [];
      const busy = st.voting.has(id);
      const reactions = it.reactions && typeof it.reactions === "object" ? it.reactions : {};
      const myReactions = new Set(Array.isArray(it.my_reactions) ? it.my_reactions : []);
      const commentsOpen = kind === "post" && st.openComments.has(id);

      let h = `<article class="oaw-feed-card${focusPostId === id ? " focus" : ""}" data-id="${esc(id)}" data-kind="${esc(kind)}">`;
      // Vote column
      h += '<div class="oaw-vote-col">';
      h += `<button type="button" class="oaw-vote-btn${myVote === 1 ? " on" : ""}" data-sact="feed-vote" data-id="${esc(id)}" data-kind="${esc(kind)}" data-dir="1" aria-label="Upvote"${busy ? " disabled" : ""}>▲</button>`;
      h += `<span class="oaw-vote-score">${votes}</span>`;
      h += `<button type="button" class="oaw-vote-btn down${myVote === -1 ? " on" : ""}" data-sact="feed-vote" data-id="${esc(id)}" data-kind="${esc(kind)}" data-dir="-1" aria-label="Downvote"${busy ? " disabled" : ""}>▼</button>`;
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
      } else if (it.visibility === "friends") {
        h += '<span class="chip g">Friends</span>';
      }
      h += `<span class="oaw-soc-time">${esc(ago(it.created_at))}</span>`;
      h += "</div>";

      if (st.editingId === id) {
        h += `<form class="oaw-soc-form" data-sform="feed-edit" data-id="${esc(id)}">`;
        h += `<textarea class="oaw-soc-textarea" name="edit_body" rows="3">${esc(st.editBody)}</textarea>`;
        h += '<div class="oaw-soc-bar">';
        h += `<select class="oaw-soc-select" name="edit_visibility">`;
        h += `<option value="public"${st.editVisibility === "public" ? " selected" : ""}>Public</option>`;
        h += `<option value="followers"${st.editVisibility === "followers" ? " selected" : ""}>Followers</option>`;
        h += `<option value="friends"${st.editVisibility === "friends" ? " selected" : ""}>Friends</option>`;
        h += "</select><span class=\"sp\"></span>";
        h += `<button type="button" class="btn sm" data-sact="feed-edit-cancel">Cancel</button>`;
        h += `<button type="submit" class="btn sm primary">Save</button>`;
        h += "</div></form>";
      } else {
        if (it.title) {
          if (kind === "thread") {
            h += `<button type="button" class="oaw-feed-title" data-sact="open-thread" data-id="${esc(id)}">${esc(it.title)}</button>`;
          } else {
            h += `<div class="oaw-feed-title" style="cursor:default">${esc(it.title)}</div>`;
          }
        }
        if (it.body) {
          const preview = String(it.body).length > 650 ? String(it.body).slice(0, 650) + "…" : String(it.body);
          h += `<div class="oaw-feed-body">${renderMd(preview)}</div>`;
        }
        if (img) {
          h += `<img class="oaw-feed-media" src="${esc(img)}" alt="Attached media" loading="lazy">`;
        }
        if (link) {
          h += `<a class="oaw-feed-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">↗ ${esc(link)}</a>`;
        }
      }
      if (tags.length) {
        h += '<div class="oaw-soc-bar">';
        for (const tg of tags.slice(0, 6)) {
          h += `<span class="chip">${esc(tg)}</span>`;
        }
        h += "</div>";
      }

      // Reaction bar
      h += '<div class="oaw-react-bar">';
      for (const [ekey, glyph] of REACTION_CHOICES) {
        const cnt = Number(reactions[ekey] || 0);
        const onCls = myReactions.has(ekey) ? " on" : "";
        h += `<button type="button" class="oaw-react-btn${onCls}" data-sact="feed-react" data-id="${esc(id)}" data-kind="${esc(kind)}" data-emoji="${esc(ekey)}" aria-pressed="${myReactions.has(ekey) ? "true" : "false"}">${esc(glyph)}${cnt > 0 ? " " + cnt : ""}</button>`;
      }
      h += "</div>";

      // Action bar
      h += '<div class="oaw-feed-acts">';
      if (kind === "thread") {
        h += `<button type="button" class="oaw-feed-act" data-sact="open-thread" data-id="${esc(id)}">💬 ${replies} ${replies === 1 ? "reply" : "replies"}</button>`;
      } else {
        h += `<button type="button" class="oaw-feed-act" data-sact="feed-comments-toggle" data-id="${esc(id)}">💬 ${replies} ${replies === 1 ? "comment" : "comments"}</button>`;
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
      if (isOwnPost && st.editingId !== id) {
        h += `<button type="button" class="oaw-feed-act" data-sact="feed-edit-start" data-id="${esc(id)}">✎ Edit</button>`;
        h += `<button type="button" class="oaw-feed-act" data-sact="feed-delete" data-id="${esc(id)}">🗑 Delete</button>`;
      }
      h += "</div>";

      // Inline nested comments for feed posts
      if (commentsOpen) {
        const cLoading = st.commentsLoading.has(id);
        const cList = st.commentsByPost[id] || [];
        const replyTarget = st.replyTargetByPost[id];
        h += '<div class="oaw-fcomments">';
        if (replyTarget) {
          h += `<div class="oaw-soc-bar"><span class="chip i">Replying to @${esc(replyTarget.author)}</span><button type="button" class="btn sm" data-sact="feed-comment-cancel-reply" data-post-id="${esc(id)}">Cancel Reply</button></div>`;
        }
        h += `<form class="oaw-soc-bar" data-sform="feed-comment" data-id="${esc(id)}">`;
        h += `<input type="text" class="oaw-soc-input" name="post_comment_body" data-post-id="${esc(id)}" value="${esc(st.commentDrafts[id] || "")}" placeholder="Write a comment…">`;
        h += `<button type="submit" class="btn sm primary"${st.commentBusy.has(id) ? " disabled" : ""}>Comment</button>`;
        h += "</form>";
        if (cLoading) {
          h += '<div class="oaw-soc-time">Loading comments…</div>';
        } else if (!cList.length) {
          h += '<div class="oaw-soc-time">No comments yet.</div>';
        } else {
          h += renderCommentNodes(id, cList, 0);
        }
        h += "</div>";
      }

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
        if (focusPostId && st.items.some((x) => String(x.id) === focusPostId)) {
          loadPostComments(focusPostId);
        }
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
      else if (t.name === "edit_body") st.editBody = t.value;
      else if (t.name === "post_comment_body") {
        const pid = t.getAttribute("data-post-id");
        if (pid) st.commentDrafts[pid] = t.value;
      }
    });

    on(ctrl, containerEl, "change", (e) => {
      const t = e.target;
      if (!t) return;
      if (t.name === "visibility") {
        st.visibility = ["followers", "friends"].includes(t.value) ? t.value : "public";
      } else if (t.name === "edit_visibility") {
        st.editVisibility = ["followers", "friends"].includes(t.value) ? t.value : "public";
      } else if (t.getAttribute("data-role") === "feed-media" && t.files && t.files[0]) {
        const file = t.files[0];
        if (!requireSignIn("uploading media")) return;
        st.mediaUploading = true;
        st.mediaName = file.name || "attachment";
        render();
        const p = uploadMediaFile(file)
          .then((up) => {
            if (!ctrl.active) return;
            st.mediaUrl = safeMediaUrl(up && up.url) || "";
            st.mediaUploading = false;
            render();
          })
          .catch((err) => {
            if (!ctrl.active) return;
            st.mediaUploading = false;
            st.mediaUrl = "";
            st.mediaName = "";
            render();
            errToast(err);
          })
          .finally(() => {
            if (st.uploadPromise === p) st.uploadPromise = null;
          });
        st.uploadPromise = p;
      }
    });

    on(ctrl, containerEl, "submit", async (e) => {
      const form = e.target.closest("[data-sform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-sform");
      if (ft === "feed-post") {
        if (!requireSignIn("posting to the Cross-World Feed")) return;
        if (st.uploadPromise) {
          try { await st.uploadPromise; } catch (_) {}
        }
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
          if (st.mediaUrl) payload.media_url = st.mediaUrl;
          await apiFetch("POST", "/api/feed/posts", payload);
          if (!ctrl.active) return;
          st.body = "";
          st.linkUrl = "";
          st.mediaUrl = "";
          st.mediaName = "";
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
      } else if (ft === "feed-edit") {
        const id = form.getAttribute("data-id");
        const body = String(st.editBody || "").trim();
        if (!id || !body) {
          toast("Write something first");
          return;
        }
        try {
          const res = await apiFetch("PATCH", `/api/feed/posts/${encodeURIComponent(id)}`, {
            body,
            visibility: st.editVisibility,
          });
          if (!ctrl.active) return;
          const idx = st.items.findIndex((x) => String(x.id) === String(id));
          if (idx >= 0 && res && res.post) st.items[idx] = res.post;
          st.editingId = null;
          toast("Post updated");
          render();
        } catch (err) {
          errToast(err);
        }
      } else if (ft === "feed-comment") {
        if (!requireSignIn("commenting")) return;
        const pid = form.getAttribute("data-id");
        const body = String(st.commentDrafts[pid] || "").trim();
        if (!pid || !body) {
          toast("Write a comment first");
          return;
        }
        st.commentBusy.add(pid);
        render();
        try {
          const payload = { body };
          const rt = st.replyTargetByPost[pid];
          if (rt && rt.id) payload.parent_id = rt.id;
          await apiFetch("POST", `/api/feed/posts/${encodeURIComponent(pid)}/comments`, payload);
          if (!ctrl.active) return;
          st.commentDrafts[pid] = "";
          delete st.replyTargetByPost[pid];
          const item = st.items.find((x) => String(x.id) === String(pid));
          if (item) {
            item.reply_count = Number(item.reply_count != null ? item.reply_count : item.comment_count || 0) + 1;
            item.comment_count = item.reply_count;
          }
          await loadPostComments(pid);
        } catch (err) {
          errToast(err);
        } finally {
          st.commentBusy.delete(pid);
          render();
        }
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
      } else if (act === "feed-clear-media") {
        st.mediaUrl = "";
        st.mediaName = "";
        render();
      } else if (act === "open-profile") {
        const login = btn.getAttribute("data-login");
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "open-space") {
        const slug = btn.getAttribute("data-slug");
        if (slug && CTX.openSpace) CTX.openSpace(slug);
      } else if (act === "open-thread") {
        const id = btn.getAttribute("data-id");
        const item = st.items.find((x) => String(x.id) === String(id)) || { id };
        if (CTX.openThread) CTX.openThread(item);
      } else if (act === "copy-link") {
        copyText(btn.getAttribute("data-url") || "", "Share link copied");
      } else if (act === "feed-edit-start") {
        const id = btn.getAttribute("data-id");
        const item = st.items.find((x) => String(x.id) === String(id));
        if (!item) return;
        st.editingId = id;
        st.editBody = String(item.body || "");
        st.editVisibility = item.visibility || "public";
        render();
      } else if (act === "feed-edit-cancel") {
        st.editingId = null;
        render();
      } else if (act === "feed-delete") {
        if (!requireSignIn("deleting post")) return;
        const id = btn.getAttribute("data-id");
        try {
          await apiFetch("DELETE", `/api/feed/posts/${encodeURIComponent(id)}`);
          if (!ctrl.active) return;
          st.items = st.items.filter((x) => String(x.id) !== String(id));
          toast("Post deleted");
          render();
        } catch (err) {
          errToast(err);
        }
      } else if (act === "feed-comments-toggle") {
        const id = btn.getAttribute("data-id");
        if (st.openComments.has(id)) {
          st.openComments.delete(id);
          render();
        } else {
          st.openComments.add(id);
          loadPostComments(id);
        }
      } else if (act === "feed-comment-reply") {
        const pid = btn.getAttribute("data-post-id");
        const cid = btn.getAttribute("data-comment-id");
        const author = btn.getAttribute("data-author") || "user";
        st.replyTargetByPost[pid] = { id: cid, author };
        render();
      } else if (act === "feed-comment-cancel-reply") {
        const pid = btn.getAttribute("data-post-id");
        delete st.replyTargetByPost[pid];
        render();
      } else if (act === "feed-react") {
        if (!requireSignIn("reacting")) return;
        const id = btn.getAttribute("data-id");
        const kind = btn.getAttribute("data-kind");
        const emoji = btn.getAttribute("data-emoji") || "+1";
        const key = `${id}:${emoji}`;
        const item = st.items.find((x) => String(x.id) === String(id));
        if (!item || st.reacting.has(key)) return;
        st.reacting.add(key);
        render();
        try {
          const ep =
            kind === "post"
              ? `/api/feed/posts/${encodeURIComponent(id)}/react`
              : `/api/threads/${encodeURIComponent(id)}/react`;
          const res = await apiFetch("POST", ep, { emoji });
          if (!ctrl.active) return;
          if (res && res.reactions) item.reactions = res.reactions;
          if (res && Array.isArray(res.my_reactions)) item.my_reactions = res.my_reactions;
        } catch (err) {
          errToast(err);
        } finally {
          st.reacting.delete(key);
          render();
        }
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
      html += `<textarea id="comment-body" data-role="comment-body" class="oaw-soc-textarea" name="top_body" rows="2" placeholder="Add a comment to this discussion…">${esc(st.topDraft)}</textarea>`;
      html += '<div class="oaw-soc-bar"><span class="sp"></span>';
      html += `<button type="submit" data-act="submit-comment" class="btn sm primary"${st.submitting ? " disabled" : ""}>${st.submitting ? "Posting…" : "Comment"}</button>`;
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
   * 4. DIRECT MESSAGES SPLIT-PANE MODAL: openDmsModal(initialPeerLogin)
   * ===================================================================== */
  function openDmsModal(initialPeerLogin) {
    if (!requireSignIn("direct messages")) return;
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
              (myId && String(m.sender_id || "") === myId) ||
              (myLogin && senderLogin === myLogin) ||
              !!m.is_mine;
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
   * 5. OPPORTUNITIES BOARD: mountOpportunitiesView() & openOpportunitiesModal()
   * ===================================================================== */
  function renderOpportunitiesCore(targetEl, opts) {
    const isModal = !!(opts && opts.isModal);
    const ctrl = isModal ? null : claimContainer(targetEl);
    let modalAlive = true;
    const isAlive = () => (isModal ? modalAlive : ctrl && ctrl.active);
    const initialFilter = opts && opts.initialFilter;
    const focusOppId = opts && opts.focusOppId ? String(opts.focusOppId) : "";
    const wantSec = String(initialFilter || "").toLowerCase() === "security";
    const wantMine = String(initialFilter || "").toLowerCase() === "mine";

    const st = {
      kind: wantSec ? "security" : wantMine ? "mine" : "",
      q: "",
      loading: true,
      error: "",
      items: [],
      myApps: [],
      showCreate: false,
      creating: false,
      form: { kind: "bounty", title: "", project_slug: "", compensation: "", skills: "", external_url: "", body: "" },
      applyOpenId: null,
      applyNotes: {},
      applying: new Set(),
      reviewOppId: focusOppId || null,
      reviewAppsByOpp: {},
      reviewLoading: new Set(),
      reviewNotes: {},
      reviewBusy: new Set(),
      editingOppId: null,
      editForm: { title: "", compensation: "", status: "open", body: "" },
    };

    function kindChipClass(k) {
      const x = String(k || "").toLowerCase();
      if (x === "bounty") return "chip y";
      if (x === "job") return "chip g";
      if (x === "gig") return "chip i";
      return "chip";
    }

    function render() {
      if (!isAlive()) return;
      const me = getMe();
      const kinds = [
        ["", "All"],
        ["bounty", "Bounty"],
        ["security", "🛡 Security / Vuln"],
        ["job", "Job"],
        ["gig", "Gig"],
        ["collab", "Collab"],
        ["mine", "My Applications"],
      ];

      let h = isModal ? '<div class="oaw-soc-modal-head">' : '<div class="oaw-view-head">';
      h += isModal
        ? '<h3>Opportunities <span class="chip">Jobs · Bounties · 🛡 Security · Gigs</span></h3>'
        : '<div><h2>Opportunities</h2><p class="sub">Jobs, Bounties, Security Audits &amp; Collaborations across openAW</p></div>';
      h += `<button type="button" class="btn sm primary" data-sact="opp-toggle-create">${st.showCreate ? "Close Form" : "+ Post Opportunity"}</button>`;
      if (isModal) h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += isModal ? '<div class="oaw-soc-modal-body">' : '<div class="oaw-view-body">';

      if (st.showCreate) {
        h += '<form class="oaw-soc-form" data-sform="opp-create">';
        h += '<div class="oaw-soc-label">Post a New Opportunity</div>';
        h += '<div class="oaw-soc-form-grid">';
        h += '<div class="fld"><label>Kind</label><select class="oaw-soc-select" name="f_kind">';
        for (const [k, lbl] of kinds.slice(1).filter(([k]) => k !== "security" && k !== "mine")) {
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
      if (st.kind !== "mine") {
        h += '<form class="oaw-soc-bar" data-sform="opp-search" style="flex:1;max-width:280px">';
        h += `<input type="search" class="oaw-soc-input" name="q" value="${esc(st.q)}" placeholder="Filter by title or skill…" style="padding:5px 9px;font-size:12.5px">`;
        h += '<button type="submit" class="btn sm">Search</button>';
        h += "</form>";
      }
      h += "</div>";

      if (st.error) {
        h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      } else if (st.loading) {
        h += '<div class="oaw-soc-empty">Loading opportunities…</div>';
      } else if (st.kind === "mine") {
        if (!me) {
          h += '<div class="oaw-soc-empty">Sign in to view your submitted applications.</div>';
        } else if (!st.myApps.length) {
          h += '<div class="oaw-soc-empty">You have not applied to any opportunities yet.</div>';
        } else {
          h += '<div class="oaw-opp-list">';
          for (const a of st.myApps) {
            h += '<article class="oaw-soc-card">';
            h += '<div class="oaw-soc-meta">';
            h += `<span class="${kindChipClass(a.opp_kind)}">${esc(a.opp_kind || "collab")}</span>`;
            h += `<span class="chip g">${esc(a.status || "submitted")}</span>`;
            if (a.compensation) h += `<span class="chip">${esc(a.compensation)}</span>`;
            h += `<span class="oaw-soc-time" style="margin-left:auto">${esc(ago(a.created_at))}</span>`;
            h += "</div>";
            h += `<div class="oaw-soc-card-title">${esc(a.opp_title || "Opportunity")}</div>`;
            if (a.note) h += `<div class="oaw-soc-card-body">Your note: ${esc(a.note)}</div>`;
            if (a.reviewer_note) h += `<div class="oaw-soc-card-body">Reviewer note: ${esc(a.reviewer_note)}</div>`;
            h += "</article>";
          }
          h += "</div>";
        }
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
          const isPoster = !!(me && o.author_login && String(me.login || "").toLowerCase() === String(o.author_login).toLowerCase());
          const isApplyOpen = st.applyOpenId === id;
          const isReviewOpen = st.reviewOppId === id;

          h += `<article class="oaw-soc-card" data-opp-card="${esc(id)}">`;
          h += '<div class="oaw-soc-meta">';
          h += `<span class="${kindChipClass(o.kind)}">${esc(o.kind || "collab")}</span>`;
          if (o.status === "closed") h += '<span class="chip">closed</span>';
          if (o.compensation) h += `<span class="chip g">${esc(o.compensation)}</span>`;
          if (o.project_slug) {
            h += `<button type="button" class="chip y" style="cursor:pointer" data-sact="opp-space" data-slug="${esc(o.project_slug)}">s/${esc(o.project_slug)}</button>`;
          }
          h += `<span class="chip">${applicants} ${applicants === 1 ? "applicant" : "applicants"}</span>`;
          h += `<span class="oaw-soc-time" style="margin-left:auto">${esc(ago(o.created_at))}</span>`;
          h += "</div>";

          if (st.editingOppId === id) {
            h += `<form class="oaw-soc-form" data-sform="opp-edit" data-opp-id="${esc(id)}">`;
            h += `<div class="fld"><label>Title</label><input type="text" class="oaw-soc-input" name="e_title" value="${esc(st.editForm.title)}"></div>`;
            h += `<div class="oaw-soc-form-grid"><div class="fld"><label>Compensation</label><input type="text" class="oaw-soc-input" name="e_compensation" value="${esc(st.editForm.compensation)}"></div>`;
            h += `<div class="fld"><label>Status</label><select class="oaw-soc-select" name="e_status"><option value="open"${st.editForm.status === "open" ? " selected" : ""}>open</option><option value="closed"${st.editForm.status === "closed" ? " selected" : ""}>closed</option></select></div></div>`;
            h += `<div class="fld"><label>Details</label><textarea class="oaw-soc-textarea" name="e_body">${esc(st.editForm.body)}</textarea></div>`;
            h += '<div class="oaw-soc-bar"><span class="sp"></span><button type="button" class="btn sm" data-sact="opp-edit-cancel">Cancel</button><button type="submit" class="btn sm primary">Save Changes</button></div>';
            h += "</form>";
          } else {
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
          }

          h += '<div class="oaw-apply-row">';
          if (applied) {
            h += '<span class="chip g">✓ Applied (submitted)</span>';
          } else if (o.status !== "closed") {
            h += `<button type="button" class="btn sm primary" data-act="apply-opp" data-opp-id="${esc(id)}"${busy ? " disabled" : ""}>⚡ Apply</button>`;
          }
          if (isPoster) {
            h += `<button type="button" class="btn sm" data-act="review-applicants" data-opp-id="${esc(id)}">Review Applicants (${applicants})</button>`;
            h += `<button type="button" class="btn sm" data-sact="opp-edit-start" data-id="${esc(id)}">✎ Edit</button>`;
            h += `<button type="button" class="btn sm" data-sact="opp-toggle-status" data-id="${esc(id)}">${o.status === "closed" ? "Reopen" : "Close"}</button>`;
          }
          if (ext) {
            h += `<a class="btn sm" href="${esc(ext)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;margin-left:auto">External Link ↗</a>`;
          }
          h += "</div>";

          if (isApplyOpen && !applied) {
            h += '<div class="oaw-opp-drawer">';
            h += `<label class="oaw-soc-label" for="opp-apply-note">Application Note</label>`;
            h += `<textarea id="opp-apply-note" name="note" class="oaw-soc-textarea" rows="2" data-opp-note="${esc(id)}" placeholder="Pitch your background, PR links, or timeline…">${esc(st.applyNotes[id] || "")}</textarea>`;
            h += '<div class="oaw-soc-bar" style="margin-top:6px"><span class="sp"></span>';
            h += `<button type="button" class="btn sm" data-sact="opp-apply-cancel">Cancel</button>`;
            h += `<button type="button" class="btn sm primary" data-act="submit-apply" data-opp-id="${esc(id)}"${busy ? " disabled" : ""}>${busy ? "Submitting…" : "Submit Application"}</button>`;
            h += "</div></div>";
          }

          if (isReviewOpen && isPoster) {
            const rLoading = st.reviewLoading.has(id);
            const apps = st.reviewAppsByOpp[id] || [];
            h += '<div class="oaw-opp-drawer">';
            h += '<div class="oaw-soc-bar" style="justify-content:space-between"><span class="oaw-soc-label">Applicant Review</span>';
            h += `<button type="button" class="btn sm" data-sact="opp-review-close">Close</button></div>`;
            if (rLoading && !apps.length) {
              h += '<div class="oaw-soc-time">Loading applications…</div>';
            } else if (!apps.length) {
              h += '<div class="oaw-soc-time">No applications received yet.</div>';
            } else {
              for (const app of apps) {
                const appId = String(app.id || "");
                const rBusy = st.reviewBusy.has(appId);
                h += `<div class="oaw-opp-app" data-app-id="${esc(appId)}">`;
                h += '<div class="oaw-soc-meta">';
                h += `<button type="button" class="oaw-soc-handle" data-sact="opp-profile" data-login="${esc(app.applicant_login)}">@${esc(app.applicant_login)}</button>`;
                h += `<span class="chip g">${esc(app.status || "submitted")}</span>`;
                if (app.profile_summary && app.profile_summary.headline) {
                  h += `<span class="oaw-soc-time">${esc(app.profile_summary.headline)}</span>`;
                }
                h += "</div>";
                if (app.note) h += `<div class="oaw-soc-card-body">${esc(app.note)}</div>`;
                h += `<div class="oaw-soc-bar" style="margin-top:6px">`;
                h += `<input type="text" class="oaw-soc-input" data-review-note="${esc(appId)}" value="${esc(st.reviewNotes[appId] != null ? st.reviewNotes[appId] : app.reviewer_note || "")}" placeholder="Reviewer note (optional)">`;
                h += `<button type="button" class="btn sm primary" data-act="accept-application" data-opp-id="${esc(id)}" data-app-id="${esc(appId)}"${rBusy ? " disabled" : ""}>Accept</button>`;
                h += `<button type="button" class="btn sm" data-sact="opp-app-status" data-opp-id="${esc(id)}" data-app-id="${esc(appId)}" data-status="reviewing"${rBusy ? " disabled" : ""}>Reviewing</button>`;
                h += `<button type="button" class="btn sm" data-sact="opp-app-status" data-opp-id="${esc(id)}" data-app-id="${esc(appId)}" data-status="shortlisted"${rBusy ? " disabled" : ""}>Shortlist</button>`;
                h += `<button type="button" class="btn sm" data-sact="opp-app-status" data-opp-id="${esc(id)}" data-app-id="${esc(appId)}" data-status="rejected"${rBusy ? " disabled" : ""}>Reject</button>`;
                h += "</div></div>";
              }
            }
            h += "</div>";
          }

          h += "</article>";
        }
        h += "</div>";
      }

      h += "</div>";
      targetEl.innerHTML = h;
    }

    async function loadApplicationsFor(oppId) {
      const hasCached = Array.isArray(st.reviewAppsByOpp[oppId]);
      if (!hasCached) st.reviewLoading.add(oppId);
      render();
      try {
        const res = await apiFetch("GET", `/api/opportunities/${encodeURIComponent(oppId)}/applications`);
        if (!isAlive()) return;
        st.reviewAppsByOpp[oppId] = Array.isArray(res && res.applications) ? res.applications : [];
      } catch (err) {
        if (!hasCached) errToast(err);
      } finally {
        st.reviewLoading.delete(oppId);
        render();
      }
    }

    async function load() {
      st.loading = true;
      st.error = "";
      render();
      try {
        if (st.kind === "mine") {
          if (getMe()) {
            const res = await apiFetch("GET", "/api/me/applications");
            if (!isAlive()) return;
            st.myApps = Array.isArray(res && res.applications) ? res.applications : [];
          } else {
            st.myApps = [];
          }
        } else {
          const qs = new URLSearchParams();
          if (st.kind === "security") {
            qs.set("kind", "bounty");
            qs.set("project", "aitherium-security");
          } else if (st.kind) {
            qs.set("kind", st.kind);
          }
          if (st.q.trim()) qs.set("q", st.q.trim());
          const res = await apiFetch("GET", `/api/opportunities?${qs.toString()}`);
          if (!isAlive()) return;
          st.items = Array.isArray(res && res.opportunities) ? res.opportunities : [];
          const me = getMe();
          if (me && me.login) {
            const myLow = String(me.login).toLowerCase();
            const mineWithApps = st.items
              .filter((o) => String(o.author_login || "").toLowerCase() === myLow && Number(o.applicant_count || 0) > 0)
              .slice(0, 5);
            await Promise.all(
              mineWithApps.map((o) =>
                apiFetch("GET", `/api/opportunities/${encodeURIComponent(o.id)}/applications`)
                  .then((r) => {
                    if (isAlive() && r && Array.isArray(r.applications)) {
                      st.reviewAppsByOpp[String(o.id)] = r.applications;
                    }
                  })
                  .catch(() => {})
              )
            );
            if (!isAlive()) return;
          }
        }
        st.loading = false;
        render();
        if (st.reviewOppId && getMe()) {
          const targetOpp = st.items.find((x) => String(x.id) === String(st.reviewOppId));
          if (targetOpp && String(targetOpp.author_login || "").toLowerCase() === String(getMe().login || "").toLowerCase()) {
            loadApplicationsFor(st.reviewOppId);
          }
        }
      } catch (e) {
        if (!isAlive()) return;
        st.loading = false;
        st.error = (e && e.message) || "Failed to load opportunities";
        render();
      }
    }

    async function updateApplicationStatus(oppId, appId, status) {
      if (st.reviewBusy.has(appId)) return;
      st.reviewBusy.add(appId);
      render();
      try {
        const res = await apiFetch(
          "PATCH",
          `/api/opportunities/${encodeURIComponent(oppId)}/applications/${encodeURIComponent(appId)}`,
          { status, reviewer_note: String(st.reviewNotes[appId] || "").trim() }
        );
        if (!isAlive()) return;
        const list = st.reviewAppsByOpp[oppId] || [];
        const app = list.find((a) => String(a.id) === String(appId));
        if (app) app.status = (res && res.application && res.application.status) || status;
        toast(`Application marked ${status}`);
      } catch (err) {
        errToast(err);
      } finally {
        st.reviewBusy.delete(appId);
        render();
      }
    }

    const bind = (evt, fn) => {
      if (isModal) targetEl["on" + evt] = fn;
      else on(ctrl, targetEl, evt, fn);
    };

    bind("input", (e) => {
      const t = e.target;
      if (!t) return;
      const noteId = t.getAttribute("data-opp-note");
      if (noteId) {
        st.applyNotes[noteId] = t.value;
        return;
      }
      const rNoteId = t.getAttribute("data-review-note");
      if (rNoteId) {
        st.reviewNotes[rNoteId] = t.value;
        return;
      }
      if (t.name === "q") st.q = t.value;
      else if (t.name && t.name.startsWith("f_")) st.form[t.name.slice(2)] = t.value;
      else if (t.name && t.name.startsWith("e_")) st.editForm[t.name.slice(2)] = t.value;
    });

    bind("change", (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name.startsWith("f_")) st.form[t.name.slice(2)] = t.value;
      else if (t.name.startsWith("e_")) st.editForm[t.name.slice(2)] = t.value;
    });

    bind("submit", async (e) => {
      const form = e.target.closest("[data-sform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-sform");
      if (ft === "opp-search") {
        load();
        return;
      }
      if (ft === "opp-edit") {
        const oppId = form.getAttribute("data-opp-id");
        try {
          await apiFetch("PATCH", `/api/opportunities/${encodeURIComponent(oppId)}`, {
            title: String(st.editForm.title || "").trim(),
            compensation: String(st.editForm.compensation || "").trim(),
            status: st.editForm.status || "open",
            body: String(st.editForm.body || "").trim(),
          });
          if (!isAlive()) return;
          st.editingOppId = null;
          toast("Opportunity updated");
          load();
        } catch (err) {
          errToast(err);
        }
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
          if (!isAlive()) return;
          st.form = { kind: "bounty", title: "", project_slug: "", compensation: "", skills: "", external_url: "", body: "" };
          st.showCreate = false;
          st.creating = false;
          toast("Opportunity published");
          load();
        } catch (err) {
          if (!isAlive()) return;
          st.creating = false;
          render();
          errToast(err);
        }
      }
    });

    bind("click", async (e) => {
      const btn = e.target.closest("[data-sact], [data-act]");
      if (!btn) return;
      const sact = btn.getAttribute("data-sact");
      const act = btn.getAttribute("data-act");
      if (sact === "close") closeModal();
      else if (sact === "opp-toggle-create") {
        if (!st.showCreate && !requireSignIn("posting an opportunity")) return;
        st.showCreate = !st.showCreate;
        render();
      } else if (sact === "opp-kind") {
        st.kind = btn.getAttribute("data-kind") || "";
        load();
      } else if (sact === "opp-space") {
        const slug = btn.getAttribute("data-slug");
        if (isModal) closeModal();
        if (slug && CTX.openSpace) CTX.openSpace(slug);
      } else if (sact === "opp-profile") {
        const login = btn.getAttribute("data-login");
        if (isModal) closeModal();
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (sact === "opp-apply-cancel") {
        st.applyOpenId = null;
        render();
      } else if (sact === "opp-review-close") {
        st.reviewOppId = null;
        render();
      } else if (sact === "opp-edit-start") {
        const id = btn.getAttribute("data-id");
        const opp = st.items.find((x) => String(x.id) === String(id));
        if (!opp) return;
        st.editingOppId = id;
        st.editForm = {
          title: String(opp.title || ""),
          compensation: String(opp.compensation || ""),
          status: opp.status || "open",
          body: String(opp.body || ""),
        };
        render();
      } else if (sact === "opp-edit-cancel") {
        st.editingOppId = null;
        render();
      } else if (sact === "opp-toggle-status") {
        const id = btn.getAttribute("data-id");
        const opp = st.items.find((x) => String(x.id) === String(id));
        if (!opp) return;
        try {
          const nextStatus = opp.status === "closed" ? "open" : "closed";
          await apiFetch("PATCH", `/api/opportunities/${encodeURIComponent(id)}`, { status: nextStatus });
          opp.status = nextStatus;
          toast(`Opportunity ${nextStatus}`);
          render();
        } catch (err) {
          errToast(err);
        }
      } else if (act === "apply-opp") {
        if (!requireSignIn("applying to opportunities")) return;
        const id = btn.getAttribute("data-opp-id");
        st.applyOpenId = st.applyOpenId === id ? null : id;
        render();
        const ta = targetEl.querySelector("#opp-apply-note");
        if (ta) ta.focus();
      } else if (act === "submit-apply") {
        if (!requireSignIn("applying to opportunities")) return;
        const id = btn.getAttribute("data-opp-id");
        const opp = st.items.find((x) => String(x.id) === String(id));
        if (!opp || st.applying.has(id)) return;
        st.applying.add(id);
        render();
        try {
          await apiFetch("POST", `/api/opportunities/${encodeURIComponent(id)}/apply`, {
            note: String(st.applyNotes[id] || "").trim(),
          });
          if (!isAlive()) return;
          opp.applied = true;
          opp.applicant_count = Number(opp.applicant_count || 0) + 1;
          st.applyOpenId = null;
          toast("Application submitted!");
        } catch (err) {
          errToast(err);
        } finally {
          st.applying.delete(id);
          render();
        }
      } else if (act === "review-applicants") {
        if (!requireSignIn("reviewing applicants")) return;
        const id = btn.getAttribute("data-opp-id");
        if (st.reviewOppId === id) {
          st.reviewOppId = null;
          render();
        } else {
          st.reviewOppId = id;
          loadApplicationsFor(id);
        }
      } else if (act === "accept-application") {
        const oppId = btn.getAttribute("data-opp-id");
        const appId = btn.getAttribute("data-app-id");
        if (oppId && appId) updateApplicationStatus(oppId, appId, "accepted");
      } else if (sact === "opp-app-status") {
        const oppId = btn.getAttribute("data-opp-id");
        const appId = btn.getAttribute("data-app-id");
        const status = btn.getAttribute("data-status");
        if (oppId && appId && status) updateApplicationStatus(oppId, appId, status);
      }
    });

    load();
    return () => { modalAlive = false; };
  }

  function mountOpportunitiesView(containerEl, opts) {
    if (!containerEl) return;
    renderOpportunitiesCore(containerEl, Object.assign({}, opts, { isModal: false }));
  }

  function openOpportunitiesModal(initialFilter) {
    let cleanup = null;
    const box = openModalShell({
      wide: true,
      onClose: () => { if (cleanup) cleanup(); },
    });
    cleanup = renderOpportunitiesCore(box, { initialFilter, isModal: true });
  }

  /* =====================================================================
   * 6. WORLD EVENTS & RSVPs MODAL: openEventsModal(projectSlug)
   * ===================================================================== */
  function formatEventDateParts(iso) {
    const ts = Date.parse(iso || "");
    if (!Number.isFinite(ts)) return { mon: "TBD", day: "--", time: "" };
    const d = new Date(ts);
    const mon = d.toLocaleDateString([], { month: "short" }).toUpperCase();
    const day = String(d.getDate()).padStart(2, "0");
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return { mon, day, time };
  }

  function openEventsModal(projectSlug) {
    let alive = true;
    const box = openModalShell({
      wide: true,
      onClose: () => { alive = false; },
    });

    const initialSlug = String(projectSlug || "").trim();
    const st = {
      scopeSlug: initialSlug,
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
      h += `<h3>World Events ${st.scopeSlug ? `<span class="chip y">s/${esc(st.scopeSlug)}</span>` : '<span class="chip">All Worlds</span>'}</h3>`;
      if (initialSlug) {
        h += `<button type="button" class="btn sm" data-sact="ev-toggle-scope">${st.scopeSlug ? "Show All Worlds" : "Only s/" + esc(initialSlug)}</button>`;
      }
      h += `<button type="button" class="btn sm primary" data-sact="ev-toggle-create">${st.showCreate ? "Close Form" : "+ Create Event"}</button>`;
      h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";

      h += '<div class="oaw-soc-modal-body">';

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
        h += '<div class="oaw-soc-empty">Loading upcoming events…</div>';
      } else if (!st.events.length) {
        h += '<div class="oaw-soc-empty">No upcoming events scheduled yet. Create the first one above!</div>';
      } else {
        h += '<div class="oaw-ev-list">';
        for (const ev of st.events) {
          const id = String(ev.id || "");
          const dp = formatEventDateParts(ev.starts_at);
          const locUrl = safeUrl(ev.location_url);
          const going = Number(ev.going_count || 0);
          const interested = Number(ev.interested_count || 0);
          const rsvp = String(ev.my_rsvp || "");
          const busy = st.rsvping.has(id);

          h += '<article class="oaw-soc-card oaw-ev-card">';
          h += '<div class="oaw-ev-date">';
          h += `<span class="oaw-ev-mon">${esc(dp.mon)}</span>`;
          h += `<span class="oaw-ev-day">${esc(dp.day)}</span>`;
          h += `<span class="oaw-ev-tm">${esc(dp.time)}</span>`;
          h += "</div>";

          h += '<div style="min-width:0;display:grid;gap:6px">';
          h += '<div class="oaw-soc-meta">';
          if (ev.project_slug) {
            h += `<button type="button" class="chip y" style="cursor:pointer" data-sact="ev-space" data-slug="${esc(ev.project_slug)}">s/${esc(ev.project_slug)}</button>`;
          }
          h += `<span class="chip g">${going} going</span>`;
          h += `<span class="chip">${interested} interested</span>`;
          h += "</div>";
          h += `<div class="oaw-soc-card-title">${esc(ev.title || "Untitled Event")}</div>`;
          if (ev.description) {
            h += `<div class="oaw-soc-card-body">${renderMd(ev.description)}</div>`;
          }
          if (locUrl) {
            h += `<a class="oaw-feed-link" href="${esc(locUrl)}" target="_blank" rel="noopener noreferrer">📍 Join / Location ↗</a>`;
          } else if (ev.location_url) {
            h += `<div class="oaw-soc-meta">📍 ${esc(ev.location_url)}</div>`;
          }

          h += '<div class="oaw-soc-bar" style="padding-top:2px">';
          h += `<button type="button" class="btn sm oaw-soc-ok${rsvp === "going" ? " on" : ""}" data-sact="ev-rsvp" data-id="${esc(id)}" data-status="${rsvp === "going" ? "none" : "going"}"${busy ? " disabled" : ""}>${rsvp === "going" ? "✓ Going" : "Going"}</button>`;
          h += `<button type="button" class="btn sm${rsvp === "interested" ? " primary" : ""}" data-sact="ev-rsvp" data-id="${esc(id)}" data-status="${rsvp === "interested" ? "none" : "interested"}"${busy ? " disabled" : ""}>${rsvp === "interested" ? "★ Interested" : "Interested"}</button>`;
          h += `<a class="btn sm" href="/api/events/${encodeURIComponent(id)}/ics" download style="text-decoration:none;margin-left:auto">↓ .ics</a>`;
          h += "</div></div></article>";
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
        const qs = st.scopeSlug ? `?project=${encodeURIComponent(st.scopeSlug)}` : "";
        const res = await apiFetch("GET", `/api/events${qs}`);
        if (!alive) return;
        st.events = Array.isArray(res && res.events) ? res.events : [];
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
      else if (act === "ev-toggle-create") {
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
  function mountProfileSocialBar(profile, containerEl, opts) {
    if (!containerEl || !profile) return;
    const login = cleanHandle(typeof profile === "string" ? profile : profile.login || "");
    if (!login) return;

    const ctrl = claimContainer(containerEl);
    const hideSpaceBtn = !!(opts && opts.hideSpaceBtn);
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
      friendState: "none", // none | friends | outgoing | incoming
      friendReqId: null,
      friendBusy: false,
      connState: "none", // none | connected | outgoing | incoming
      connReqId: null,
      connBusy: false,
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
      if (st.friendState === "friends" && !isSelf) {
        h += '<span class="chip g">Friends ✓</span>';
      }
      if (st.connState === "connected" && !isSelf) {
        h += '<span class="chip i">Connected ✓</span>';
      }
      h += "</div>";

      h += '<div class="oaw-prof-acts">';
      if (!isSelf) {
        const followLabel = st.isMutual ? "Mutual ✓" : st.isFollowing ? "Following ✓" : "+ Follow";
        const followCls = st.isFollowing ? "btn sm oaw-soc-ok" : "btn sm primary";
        h += `<button type="button" class="${followCls}" data-sact="prof-follow"${st.followBusy ? " disabled" : ""} title="${st.isFollowing ? "Click to unfollow" : "Follow @" + esc(login)}">${esc(followLabel)}</button>`;

        const frLabel =
          st.friendState === "friends"
            ? "Unfriend"
            : st.friendState === "incoming"
              ? "Accept Friend"
              : st.friendState === "outgoing"
                ? "Friend Pending"
                : "+ Add Friend";
        h += `<button type="button" class="btn sm" data-sact="prof-friend"${st.friendBusy || st.friendState === "outgoing" ? " disabled" : ""}>${esc(frLabel)}</button>`;

        const cnLabel =
          st.connState === "connected"
            ? "Disconnect"
            : st.connState === "incoming"
              ? "Accept Connect"
              : st.connState === "outgoing"
                ? "Connect Pending"
                : "+ Connect";
        h += `<button type="button" class="btn sm" data-sact="prof-connect"${st.connBusy || st.connState === "outgoing" ? " disabled" : ""}>${esc(cnLabel)}</button>`;

        h += `<button type="button" class="btn sm" data-sact="prof-dm">✉ Message</button>`;
      }
      if (!hideSpaceBtn) {
        h += `<a class="btn sm" href="#u=${encodeURIComponent(login)}" data-sact="prof-user-space" data-login="${esc(login)}" style="text-decoration:none">✦ Space</a>`;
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
        const wantPeerRel = !isSelf && !!getMe();
        const [net, end, fr, cn] = await Promise.all([
          apiFetch("GET", `/api/profiles/${encodeURIComponent(login)}/network`).catch(() => null),
          apiFetch("GET", `/api/profiles/${encodeURIComponent(login)}/endorsements`).catch(() => null),
          wantPeerRel ? apiFetch("GET", "/api/friends").catch(() => null) : Promise.resolve(null),
          wantPeerRel ? apiFetch("GET", "/api/connections").catch(() => null) : Promise.resolve(null),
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
        const low = login.toLowerCase();
        if (fr) {
          const isFr = (fr.friends || []).some((x) => String(x.login || "").toLowerCase() === low);
          const incFr = (fr.incoming || []).find((x) => String(x.requester_login || x.login || "").toLowerCase() === low);
          const outFr = (fr.outgoing || []).find((x) => String(x.recipient_login || x.login || "").toLowerCase() === low);
          if (isFr) { st.friendState = "friends"; st.friendReqId = null; }
          else if (incFr) { st.friendState = "incoming"; st.friendReqId = incFr.id; }
          else if (outFr) { st.friendState = "outgoing"; st.friendReqId = outFr.id; }
          else { st.friendState = "none"; st.friendReqId = null; }
        }
        if (cn) {
          const isCn = (cn.connections || []).some((x) => String(x.login || "").toLowerCase() === low);
          const incCn = (cn.incoming || []).find((x) => String(x.requester_login || x.login || "").toLowerCase() === low);
          const outCn = (cn.outgoing || []).find((x) => String(x.recipient_login || x.login || "").toLowerCase() === low);
          if (isCn) { st.connState = "connected"; st.connReqId = null; }
          else if (incCn) { st.connState = "incoming"; st.connReqId = incCn.id; }
          else if (outCn) { st.connState = "outgoing"; st.connReqId = outCn.id; }
          else { st.connState = "none"; st.connReqId = null; }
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
      } else if (act === "prof-user-space") {
        const target = btn.getAttribute("data-login");
        if (target && CTX.openUserSpace) {
          e.preventDefault();
          CTX.openUserSpace(target);
        }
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
      } else if (act === "prof-friend") {
        if (!requireSignIn("adding friends")) return;
        if (st.friendBusy) return;
        st.friendBusy = true;
        render();
        try {
          if (st.friendState === "friends") {
            await apiFetch("DELETE", `/api/friends/${encodeURIComponent(login)}`);
            st.friendState = "none";
            toast(`Removed @${login} from friends`);
          } else if (st.friendState === "incoming" && st.friendReqId) {
            await apiFetch("POST", `/api/friends/requests/${encodeURIComponent(st.friendReqId)}/accept`);
            st.friendState = "friends";
            toast(`You and @${login} are now friends`);
          } else {
            const res = await apiFetch("POST", "/api/friends/request", { login });
            st.friendState = res && res.status === "accepted" ? "friends" : "outgoing";
            toast(st.friendState === "friends" ? `You and @${login} are now friends` : `Friend request sent to @${login}`);
          }
        } catch (err) {
          errToast(err);
        } finally {
          st.friendBusy = false;
          render();
        }
      } else if (act === "prof-connect") {
        if (!requireSignIn("connecting")) return;
        if (st.connBusy) return;
        st.connBusy = true;
        render();
        try {
          if (st.connState === "connected") {
            await apiFetch("DELETE", `/api/connections/${encodeURIComponent(login)}`);
            st.connState = "none";
            toast(`Disconnected from @${login}`);
          } else if (st.connState === "incoming" && st.connReqId) {
            await apiFetch("POST", `/api/connections/requests/${encodeURIComponent(st.connReqId)}/accept`);
            st.connState = "connected";
            toast(`Connected with @${login}`);
          } else {
            const res = await apiFetch("POST", "/api/connections/request", { login, note: "" });
            st.connState = res && res.status === "accepted" ? "connected" : "outgoing";
            toast(st.connState === "connected" ? `Connected with @${login}` : `Connection request sent to @${login}`);
          }
        } catch (err) {
          errToast(err);
        } finally {
          st.connBusy = false;
          render();
        }
      }
    });

    load();
  }

  /* =====================================================================
   * 9. FRIENDS VIEW & MODAL: mountFriendsView() / openFriendsModal()
   * ===================================================================== */
  function renderFriendsCore(targetEl, isModal) {
    const ctrl = isModal ? null : claimContainer(targetEl);
    let modalAlive = true;
    const isAlive = () => (isModal ? modalAlive : ctrl && ctrl.active);
    const st = { loading: true, error: "", friends: [], incoming: [], outgoing: [], targetLogin: "", busy: false };

    function render() {
      if (!isAlive()) return;
      const me = getMe();
      let h = isModal ? '<div class="oaw-soc-modal-head">' : '<div class="oaw-view-head">';
      h += isModal ? "<h3>Friends</h3>" : '<div><h2>Friends</h2><p class="sub">Mutual friendships unlock friend-only feed posts and Personal Spaces</p></div>';
      h += '<button type="button" class="btn sm" data-sact="fr-refresh">↻ Refresh</button>';
      if (isModal) h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";
      h += isModal ? '<div class="oaw-soc-modal-body">' : '<div class="oaw-view-body">';

      if (!me) {
        h += '<div class="oaw-soc-empty">Sign in to manage friend requests and mutual friends.</div>';
      } else {
        h += '<form class="oaw-soc-bar" data-sform="fr-add" style="margin-bottom:12px">';
        h += `<input type="text" class="oaw-soc-input" name="friend_login" value="${esc(st.targetLogin)}" placeholder="Send friend request by @login (e.g. bob)">`;
        h += `<button type="submit" class="btn sm primary"${st.busy ? " disabled" : ""}>Add Friend</button>`;
        h += "</form>";

        if (st.error) h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
        else if (st.loading) h += '<div class="oaw-soc-empty">Loading friends…</div>';
        else {
          if (st.incoming.length) {
            h += `<div class="oaw-soc-label" style="margin-top:8px">Incoming Requests (${st.incoming.length})</div><div class="oaw-opp-list">`;
            for (const r of st.incoming) {
              h += '<div class="oaw-soc-card"><div class="oaw-soc-meta">';
              h += avatar(r.requester_login, 24);
              h += `<button type="button" class="oaw-soc-handle" data-sact="fr-space" data-login="${esc(r.requester_login)}">@${esc(r.requester_login)}</button>`;
              h += `<span class="sp"></span>`;
              h += `<button type="button" class="btn sm primary" data-sact="fr-accept" data-id="${esc(r.id)}">Accept</button>`;
              h += `<button type="button" class="btn sm" data-sact="fr-decline" data-id="${esc(r.id)}">Decline</button>`;
              h += "</div></div>";
            }
            h += "</div>";
          }
          if (st.outgoing.length) {
            h += `<div class="oaw-soc-label" style="margin-top:12px">Sent Requests (${st.outgoing.length})</div><div class="oaw-opp-list">`;
            for (const r of st.outgoing) {
              h += '<div class="oaw-soc-card"><div class="oaw-soc-meta">';
              h += avatar(r.recipient_login, 24);
              h += `<button type="button" class="oaw-soc-handle" data-sact="fr-space" data-login="${esc(r.recipient_login)}">@${esc(r.recipient_login)}</button>`;
              h += '<span class="chip">Pending</span><span class="sp"></span>';
              h += `<button type="button" class="btn sm" data-sact="fr-cancel" data-id="${esc(r.id)}">Cancel</button>`;
              h += "</div></div>";
            }
            h += "</div>";
          }
          h += `<div class="oaw-soc-label" style="margin-top:12px">Friends (${st.friends.length})</div>`;
          if (!st.friends.length) {
            h += '<div class="oaw-soc-empty">No friends added yet.</div>';
          } else {
            h += '<div class="oaw-opp-list">';
            for (const f of st.friends) {
              h += '<div class="oaw-soc-card"><div class="oaw-soc-meta">';
              h += avatar(f.login, 26);
              h += `<b>${esc(f.name || f.login)}</b> `;
              h += `<button type="button" class="oaw-soc-handle" data-sact="fr-space" data-login="${esc(f.login)}">@${esc(f.login)}</button>`;
              h += '<span class="sp"></span>';
              h += `<a class="btn sm" href="#u=${encodeURIComponent(f.login)}" style="text-decoration:none">Space</a>`;
              h += `<button type="button" class="btn sm" data-sact="fr-dm" data-login="${esc(f.login)}">DM</button>`;
              h += `<button type="button" class="btn sm oaw-soc-danger" data-sact="fr-remove" data-login="${esc(f.login)}">Unfriend</button>`;
              h += "</div></div>";
            }
            h += "</div>";
          }
        }
      }
      h += "</div>";
      targetEl.innerHTML = h;
    }

    async function load() {
      if (!getMe()) {
        st.loading = false;
        render();
        return;
      }
      st.loading = true;
      st.error = "";
      render();
      try {
        const res = await apiFetch("GET", "/api/friends");
        if (!isAlive()) return;
        st.friends = Array.isArray(res && res.friends) ? res.friends : [];
        st.incoming = Array.isArray(res && res.incoming) ? res.incoming : [];
        st.outgoing = Array.isArray(res && res.outgoing) ? res.outgoing : [];
        st.loading = false;
        render();
      } catch (err) {
        if (!isAlive()) return;
        st.loading = false;
        st.error = (err && err.message) || "Failed to load friends";
        render();
      }
    }

    const bind = (evt, fn) => {
      if (isModal) targetEl["on" + evt] = fn;
      else on(ctrl, targetEl, evt, fn);
    };

    bind("input", (e) => {
      if (e.target && e.target.name === "friend_login") st.targetLogin = e.target.value;
    });

    bind("submit", async (e) => {
      const form = e.target.closest('[data-sform="fr-add"]');
      if (!form) return;
      e.preventDefault();
      const login = cleanHandle(st.targetLogin);
      if (!login) { toast("Enter a valid login handle"); return; }
      st.busy = true;
      render();
      try {
        await apiFetch("POST", "/api/friends/request", { login });
        if (!isAlive()) return;
        st.targetLogin = "";
        toast(`Friend request sent to @${login}`);
        load();
      } catch (err) {
        errToast(err);
      } finally {
        st.busy = false;
        render();
      }
    });

    bind("click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") closeModal();
      else if (act === "fr-refresh") load();
      else if (act === "fr-space") {
        const login = btn.getAttribute("data-login");
        if (isModal) closeModal();
        if (login && CTX.openUserSpace) CTX.openUserSpace(login);
        else if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "fr-dm") {
        const login = btn.getAttribute("data-login");
        if (isModal) closeModal();
        if (login) openDmsModal(login);
      } else if (act === "fr-accept" || act === "fr-decline" || act === "fr-cancel") {
        const id = btn.getAttribute("data-id");
        const verb = act === "fr-accept" ? "accept" : act === "fr-decline" ? "decline" : "cancel";
        try {
          await apiFetch("POST", `/api/friends/requests/${encodeURIComponent(id)}/${verb}`);
          toast(`Friend request ${verb}ed`);
          load();
        } catch (err) { errToast(err); }
      } else if (act === "fr-remove") {
        const login = btn.getAttribute("data-login");
        try {
          await apiFetch("DELETE", `/api/friends/${encodeURIComponent(login)}`);
          toast(`Removed @${login} from friends`);
          load();
        } catch (err) { errToast(err); }
      }
    });

    load();
    return () => { modalAlive = false; };
  }

  function mountFriendsView(containerEl) {
    if (!containerEl) return;
    renderFriendsCore(containerEl, false);
  }

  function openFriendsModal() {
    let cleanup = null;
    const box = openModalShell({ wide: false, onClose: () => { if (cleanup) cleanup(); } });
    cleanup = renderFriendsCore(box, true);
  }

  /* =====================================================================
   * 10. PROFESSIONAL CONNECTIONS NETWORK: mountNetworkView() / openNetworkModal()
   * ===================================================================== */
  function renderNetworkCore(targetEl, isModal) {
    const ctrl = isModal ? null : claimContainer(targetEl);
    let modalAlive = true;
    const isAlive = () => (isModal ? modalAlive : ctrl && ctrl.active);
    const st = { loading: true, error: "", connections: [], incoming: [], outgoing: [], targetLogin: "", note: "", busy: false };

    function render() {
      if (!isAlive()) return;
      const me = getMe();
      let h = isModal ? '<div class="oaw-soc-modal-head">' : '<div class="oaw-view-head">';
      h += isModal ? "<h3>Professional Network</h3>" : '<div><h2>Professional Network</h2><p class="sub">Builder connections, companies, roles, and endorsements</p></div>';
      h += '<button type="button" class="btn sm" data-sact="cn-refresh">↻ Refresh</button>';
      if (isModal) h += '<button type="button" class="ibtn" data-sact="close" aria-label="Close">✕</button>';
      h += "</div>";
      h += isModal ? '<div class="oaw-soc-modal-body">' : '<div class="oaw-view-body">';

      if (!me) {
        h += '<div class="oaw-soc-empty">Sign in to manage your professional connections.</div>';
      } else {
        h += '<form class="oaw-soc-form" data-sform="cn-add" style="margin-bottom:12px">';
        h += '<div class="oaw-soc-form-grid">';
        h += `<input type="text" class="oaw-soc-input" name="conn_login" value="${esc(st.targetLogin)}" placeholder="Builder @login">`;
        h += `<input type="text" class="oaw-soc-input" name="conn_note" value="${esc(st.note)}" placeholder="Optional intro note">`;
        h += "</div>";
        h += `<div class="oaw-soc-bar"><span class="sp"></span><button type="submit" class="btn sm primary"${st.busy ? " disabled" : ""}>Send Connection Request</button></div>`;
        h += "</form>";

        if (st.error) h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
        else if (st.loading) h += '<div class="oaw-soc-empty">Loading connections…</div>';
        else {
          if (st.incoming.length) {
            h += `<div class="oaw-soc-label" style="margin-top:8px">Incoming Requests (${st.incoming.length})</div><div class="oaw-opp-list">`;
            for (const r of st.incoming) {
              h += '<div class="oaw-soc-card"><div class="oaw-soc-meta">';
              h += avatar(r.requester_login, 24);
              h += `<button type="button" class="oaw-soc-handle" data-sact="cn-profile" data-login="${esc(r.requester_login)}">@${esc(r.requester_login)}</button>`;
              if (r.title || r.company) h += `<span class="chip">${esc([r.title, r.company].filter(Boolean).join(" @ "))}</span>`;
              h += '<span class="sp"></span>';
              h += `<button type="button" class="btn sm primary" data-sact="cn-accept" data-id="${esc(r.id)}">Accept</button>`;
              h += `<button type="button" class="btn sm" data-sact="cn-decline" data-id="${esc(r.id)}">Decline</button>`;
              h += "</div>";
              if (r.note) h += `<div class="oaw-soc-card-body">${esc(r.note)}</div>`;
              h += "</div>";
            }
            h += "</div>";
          }
          if (st.outgoing.length) {
            h += `<div class="oaw-soc-label" style="margin-top:12px">Pending Invitations (${st.outgoing.length})</div><div class="oaw-opp-list">`;
            for (const r of st.outgoing) {
              h += '<div class="oaw-soc-card"><div class="oaw-soc-meta">';
              h += avatar(r.recipient_login, 24);
              h += `<button type="button" class="oaw-soc-handle" data-sact="cn-profile" data-login="${esc(r.recipient_login)}">@${esc(r.recipient_login)}</button>`;
              h += '<span class="chip">Pending</span><span class="sp"></span>';
              h += `<button type="button" class="btn sm" data-sact="cn-cancel" data-id="${esc(r.id)}">Withdraw</button>`;
              h += "</div></div>";
            }
            h += "</div>";
          }
          h += `<div class="oaw-soc-label" style="margin-top:12px">Connections (${st.connections.length})</div>`;
          if (!st.connections.length) {
            h += '<div class="oaw-soc-empty">No accepted connections yet.</div>';
          } else {
            h += '<div class="oaw-opp-list">';
            for (const c of st.connections) {
              h += '<div class="oaw-soc-card"><div class="oaw-soc-meta">';
              h += avatar(c.login, 26);
              h += `<b>${esc(c.name || c.login)}</b>`;
              h += `<button type="button" class="oaw-soc-handle" data-sact="cn-profile" data-login="${esc(c.login)}">@${esc(c.login)}</button>`;
              if (c.title || c.company) h += `<span class="chip i">${esc([c.title, c.company].filter(Boolean).join(" @ "))}</span>`;
              h += '<span class="sp"></span>';
              h += `<a class="btn sm" href="#u=${encodeURIComponent(c.login)}" style="text-decoration:none">Space</a>`;
              h += `<button type="button" class="btn sm" data-sact="cn-dm" data-login="${esc(c.login)}">Message</button>`;
              h += `<button type="button" class="btn sm oaw-soc-danger" data-sact="cn-remove" data-login="${esc(c.login)}">Remove</button>`;
              h += "</div>";
              if (c.headline) h += `<div class="oaw-soc-card-body">${esc(c.headline)}</div>`;
              h += "</div>";
            }
            h += "</div>";
          }
        }
      }
      h += "</div>";
      targetEl.innerHTML = h;
    }

    async function load() {
      if (!getMe()) {
        st.loading = false;
        render();
        return;
      }
      st.loading = true;
      st.error = "";
      render();
      try {
        const res = await apiFetch("GET", "/api/connections");
        if (!isAlive()) return;
        st.connections = Array.isArray(res && res.connections) ? res.connections : [];
        st.incoming = Array.isArray(res && res.incoming) ? res.incoming : [];
        st.outgoing = Array.isArray(res && res.outgoing) ? res.outgoing : [];
        st.loading = false;
        render();
      } catch (err) {
        if (!isAlive()) return;
        st.loading = false;
        st.error = (err && err.message) || "Failed to load connections";
        render();
      }
    }

    const bind = (evt, fn) => {
      if (isModal) targetEl["on" + evt] = fn;
      else on(ctrl, targetEl, evt, fn);
    };

    bind("input", (e) => {
      if (!e.target) return;
      if (e.target.name === "conn_login") st.targetLogin = e.target.value;
      else if (e.target.name === "conn_note") st.note = e.target.value;
    });

    bind("submit", async (e) => {
      const form = e.target.closest('[data-sform="cn-add"]');
      if (!form) return;
      e.preventDefault();
      const login = cleanHandle(st.targetLogin);
      if (!login) { toast("Enter a valid login handle"); return; }
      st.busy = true;
      render();
      try {
        await apiFetch("POST", "/api/connections/request", { login, note: String(st.note || "").trim() });
        if (!isAlive()) return;
        st.targetLogin = "";
        st.note = "";
        toast(`Connection request sent to @${login}`);
        load();
      } catch (err) { errToast(err); }
      finally { st.busy = false; render(); }
    });

    bind("click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "close") closeModal();
      else if (act === "cn-refresh") load();
      else if (act === "cn-profile") {
        const login = btn.getAttribute("data-login");
        if (isModal) closeModal();
        if (login && CTX.openProfile) CTX.openProfile(login);
      } else if (act === "cn-dm") {
        const login = btn.getAttribute("data-login");
        if (isModal) closeModal();
        if (login) openDmsModal(login);
      } else if (act === "cn-accept" || act === "cn-decline" || act === "cn-cancel") {
        const id = btn.getAttribute("data-id");
        const verb = act === "cn-accept" ? "accept" : act === "cn-decline" ? "decline" : "cancel";
        try {
          await apiFetch("POST", `/api/connections/requests/${encodeURIComponent(id)}/${verb}`);
          toast(`Connection ${verb}ed`);
          load();
        } catch (err) { errToast(err); }
      } else if (act === "cn-remove") {
        const login = btn.getAttribute("data-login");
        try {
          await apiFetch("DELETE", `/api/connections/${encodeURIComponent(login)}`);
          toast(`Removed @${login} from connections`);
          load();
        } catch (err) { errToast(err); }
      }
    });

    load();
    return () => { modalAlive = false; };
  }

  function mountNetworkView(containerEl) {
    if (!containerEl) return;
    renderNetworkCore(containerEl, false);
  }

  function openNetworkModal() {
    let cleanup = null;
    const box = openModalShell({ wide: true, onClose: () => { if (cleanup) cleanup(); } });
    cleanup = renderNetworkCore(box, true);
  }

  /* =====================================================================
   * 11. PERSONAL SPACES STUDIO (#space) & SPACE VIEWER (#u=<login>)
   * ===================================================================== */
  const SPACE_PRESETS = {
    darkglass: { accent: "#5FA8FF", bg: "#0d0c0a", surface: "#171512", text: "#f3efe6" },
    retro: { accent: "#FF6EC7", bg: "#140c24", surface: "#1e1336", text: "#f6ecff" },
    neon: { accent: "#39FF88", bg: "#071013", surface: "#0e1c21", text: "#e8fff3" },
    minimal: { accent: "#2563EB", bg: "#f8fafc", surface: "#ffffff", text: "#0f172a" },
    warm: { accent: "#F59E0B", bg: "#1a130d", surface: "#261c13", text: "#fdf4e7" },
    ocean: { accent: "#38BDF8", bg: "#081420", surface: "#0f2236", text: "#e0f2fe" },
  };

  function spaceCanvasStyleAttr(sp) {
    const accent = safeHex(sp && sp.accent_color, "#5FA8FF");
    const bg = safeHex(sp && sp.bg_color, "#0d0c0a");
    const surface = safeHex(sp && sp.surface_color, "#171512");
    const text = safeHex(sp && sp.text_color, "#f3efe6");
    const fontKey = safeSpaceFont(sp && sp.font_family);
    const fontStack = SPACE_FONT_STACKS[fontKey];
    return `--space-accent:${accent};--space-bg:${bg};--space-surface:${surface};--space-text:${text};--space-font:${fontStack}`;
  }

  function renderGuestbookHtml(entries, spaceLogin, me, stDraft, stBusy) {
    let h = '<section class="oaw-space-card oaw-space-gb">';
    h += `<div class="oaw-soc-label">Guestbook (${entries.length})</div>`;
    if (me) {
      h += '<form class="oaw-soc-bar" data-sform="gb-post" style="margin:8px 0">';
      h += `<input type="text" class="oaw-soc-input" name="gb_body" value="${esc(stDraft || "")}" placeholder="Sign @${esc(spaceLogin)}'s guestbook…">`;
      h += `<button type="submit" class="btn sm primary"${stBusy ? " disabled" : ""}>Sign</button>`;
      h += "</form>";
    }
    if (!entries.length) {
      h += '<div class="oaw-soc-time">No guestbook entries yet.</div>';
    } else {
      h += '<div class="oaw-gb-list">';
      for (const e of entries) {
        const canDel = !!(
          me &&
          (String(me.login || "").toLowerCase() === String(spaceLogin || "").toLowerCase() ||
            String(me.login || "").toLowerCase() === String(e.author_login || "").toLowerCase())
        );
        h += `<div class="oaw-gb-item" data-gb-id="${esc(e.id)}">`;
        h += '<div class="oaw-soc-meta">';
        h += avatar(e.author_login, 20);
        h += `<button type="button" class="oaw-soc-handle" data-sact="sp-visit" data-login="${esc(e.author_login)}">@${esc(e.author_login)}</button>`;
        h += `<span class="oaw-soc-time">${esc(ago(e.created_at))}</span>`;
        if (canDel) {
          h += `<button type="button" class="btn sm" style="margin-left:auto" data-sact="gb-del" data-id="${esc(e.id)}">Delete</button>`;
        }
        h += "</div>";
        h += `<div class="oaw-gb-body">${esc(e.body || "")}</div>`;
        h += "</div>";
      }
      h += "</div>";
    }
    h += "</section>";
    return h;
  }

  function mountSpaceStudio(containerEl) {
    if (!containerEl) return;
    const ctrl = claimContainer(containerEl);
    const me = getMe();
    const st = {
      loading: true,
      error: "",
      saving: false,
      uploadingMedia: false,
      uploadingSong: false,
      uploadPromise: null,
      songUploadPromise: null,
      gbDraft: "",
      gbBusy: false,
      guestbook: [],
      form: {
        title: me ? `${me.name || me.login}'s Space` : "My Space",
        tagline: "",
        theme_preset: "darkglass",
        accent_color: "#5FA8FF",
        bg_color: "#0d0c0a",
        surface_color: "#171512",
        text_color: "#f3efe6",
        font_family: "system",
        layout_mode: "classic",
        custom_bio_md: "",
        featured_media_id: null,
        featured_media_url: "",
        top_friends_text: "",
        profile_song_title: "",
        profile_song_media_id: null,
        profile_song_media_url: "",
        visibility: "public",
      },
    };

    function render() {
      if (!ctrl.active) return;
      const curMe = getMe();
      let h = '<div class="oaw-view-head">';
      h += '<div><h2>Personal Space Studio</h2><p class="sub">Customize your MySpace-inspired openAW corner with safe CSS themes, bio markdown, music, featured media &amp; guestbook</p></div>';
      if (curMe) {
        h += `<a class="btn sm" href="#u=${encodeURIComponent(curMe.login)}" style="text-decoration:none">View Public Space ↗</a>`;
      }
      h += "</div>";

      if (!curMe) {
        h += '<div class="oaw-soc-empty">Sign in to customize your Personal Space.</div>';
        containerEl.innerHTML = h;
        return;
      }
      if (st.error) h += `<div class="oaw-soc-err">${esc(st.error)}</div>`;
      if (st.loading) {
        h += '<div class="oaw-soc-empty">Loading your Personal Space…</div>';
        containerEl.innerHTML = h;
        return;
      }

      const f = st.form;
      const imgUrl = safeMediaUrl(f.featured_media_url);
      const songUrl = safeMediaUrl(f.profile_song_media_url);

      h += '<div class="oaw-space-studio-grid">';
      h += '<form class="oaw-soc-form oaw-space-editor" data-sform="space-save">';
      h += `<div class="fld"><label for="space-title">Space Title</label><input id="space-title" type="text" class="oaw-soc-input" name="space_title" value="${esc(f.title)}" placeholder="My Retro Synth Lab"></div>`;
      h += `<div class="fld"><label>Tagline</label><input type="text" class="oaw-soc-input" name="tagline" value="${esc(f.tagline)}" placeholder="Building decentralized tools at midnight"></div>`;
      h += `<div class="fld"><label>Custom Bio (Markdown)</label><textarea class="oaw-soc-textarea" name="custom_bio_md" rows="4" placeholder="Write your Space bio in Markdown…">${esc(f.custom_bio_md)}</textarea></div>`;

      h += '<div class="oaw-soc-form-grid">';
      h += '<div class="fld"><label>Theme Preset</label><select class="oaw-soc-select" name="theme_preset">';
      for (const p of Object.keys(SPACE_PRESETS)) {
        h += `<option value="${esc(p)}"${f.theme_preset === p ? " selected" : ""}>${esc(p)}</option>`;
      }
      h += "</select></div>";
      h += '<div class="fld"><label>Font</label><select class="oaw-soc-select" name="font_family">';
      for (const fk of Object.keys(SPACE_FONT_STACKS)) {
        h += `<option value="${esc(fk)}"${f.font_family === fk ? " selected" : ""}>${esc(fk)}</option>`;
      }
      h += "</select></div>";
      h += "</div>";

      h += '<div class="oaw-soc-form-grid">';
      h += `<div class="fld"><label>Accent Hex</label><input type="text" class="oaw-soc-input" name="accent_color" value="${esc(f.accent_color)}" placeholder="#5FA8FF"></div>`;
      h += `<div class="fld"><label>Background Hex</label><input type="text" class="oaw-soc-input" name="bg_color" value="${esc(f.bg_color)}" placeholder="#0d0c0a"></div>`;
      h += `<div class="fld"><label>Surface Hex</label><input type="text" class="oaw-soc-input" name="surface_color" value="${esc(f.surface_color)}" placeholder="#171512"></div>`;
      h += `<div class="fld"><label>Text Hex</label><input type="text" class="oaw-soc-input" name="text_color" value="${esc(f.text_color)}" placeholder="#f3efe6"></div>`;
      h += "</div>";

      h += '<div class="oaw-soc-form-grid">';
      h += '<div class="fld"><label>Layout</label><select class="oaw-soc-select" name="layout_mode">';
      for (const lm of ["classic", "zine", "showcase"]) {
        h += `<option value="${esc(lm)}"${f.layout_mode === lm ? " selected" : ""}>${esc(lm)}</option>`;
      }
      h += "</select></div>";
      h += '<div class="fld"><label>Visibility</label><select class="oaw-soc-select" name="visibility">';
      for (const v of ["public", "friends", "private"]) {
        h += `<option value="${esc(v)}"${f.visibility === v ? " selected" : ""}>${esc(v)}</option>`;
      }
      h += "</select></div>";
      h += "</div>";

      h += `<div class="fld"><label>Top Friends (comma-separated logins, max 8)</label><input type="text" class="oaw-soc-input" name="top_friends" value="${esc(f.top_friends_text)}" placeholder="alice, bob, carol"></div>`;
      h += `<div class="fld"><label>Profile Song Title</label><input type="text" class="oaw-soc-input" name="profile_song_title" value="${esc(f.profile_song_title)}" placeholder="Midnight Synthwave"></div>`;

      h += '<div class="oaw-soc-form-grid">';
      h += `<div class="fld"><label for="space-media-file">Featured Image</label><input id="space-media-file" data-role="space-media" type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="oaw-soc-input">${st.uploadingMedia ? '<span class="chip i">Uploading image…</span>' : ""}</div>`;
      h += `<div class="fld"><label for="space-song-file">Profile Song Audio</label><input id="space-song-file" data-role="space-song" type="file" accept="audio/mpeg,audio/mp3,audio/ogg,audio/wav,audio/webm" class="oaw-soc-input">${st.uploadingSong ? '<span class="chip i">Uploading audio…</span>' : ""}</div>`;
      h += "</div>";

      h += '<div class="oaw-soc-bar"><span class="sp"></span>';
      h += `<button id="space-save" data-act="save-space" type="submit" class="btn sm primary"${st.saving ? " disabled" : ""}>${st.saving ? "Saving…" : "Save Space"}</button>`;
      h += "</div></form>";

      // Live Preview + Guestbook (strictly CSS custom properties, no style tags)
      h += `<div class="oaw-space-canvas layout-${esc(f.layout_mode || "classic")}" style="${esc(spaceCanvasStyleAttr(f))}">`;
      h += '<div class="oaw-space-hero">';
      h += avatar(curMe.login, 44);
      h += '<div class="oaw-space-hero-text">';
      h += `<h3 class="oaw-space-title">${esc(f.title || (curMe.login + "'s Space"))}</h3>`;
      if (f.tagline) h += `<p class="oaw-space-tagline">${esc(f.tagline)}</p>`;
      h += `<div class="oaw-soc-meta"><span>@${esc(curMe.login)}</span><span class="chip">${esc(f.visibility)}</span></div>`;
      h += "</div></div>";

      if (imgUrl) {
        h += `<div class="oaw-space-card"><img class="oaw-space-media" src="${esc(imgUrl)}" alt="Featured Space media"></div>`;
      }
      if (songUrl || f.profile_song_title) {
        h += '<div class="oaw-space-card oaw-space-song">';
        if (f.profile_song_title) h += `<div class="oaw-soc-label">♫ ${esc(f.profile_song_title)}</div>`;
        if (songUrl) h += `<audio controls src="${esc(songUrl)}" style="width:100%;margin-top:6px"></audio>`;
        h += "</div>";
      }
      if (f.custom_bio_md) {
        h += `<div class="oaw-space-card oaw-space-bio">${renderMd(f.custom_bio_md)}</div>`;
      }
      const tfList = String(f.top_friends_text || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
      if (tfList.length) {
        h += '<div class="oaw-space-card"><div class="oaw-soc-label">Top Friends</div><div class="oaw-top-friends">';
        for (const fl of tfList) {
          h += `<button type="button" class="oaw-top-friend" data-sact="sp-visit" data-login="${esc(fl)}">${avatar(fl, 28)}<span>@${esc(fl)}</span></button>`;
        }
        h += "</div></div>";
      }
      h += renderGuestbookHtml(st.guestbook, curMe.login, curMe, st.gbDraft, st.gbBusy);
      h += "</div></div>";

      containerEl.innerHTML = h;
    }

    async function load() {
      const curMe = getMe();
      if (!curMe) {
        st.loading = false;
        render();
        return;
      }
      st.loading = true;
      st.error = "";
      render();
      try {
        const [spRes, gbRes] = await Promise.all([
          apiFetch("GET", `/api/spaces/user/${encodeURIComponent(curMe.login)}`),
          apiFetch("GET", `/api/spaces/user/${encodeURIComponent(curMe.login)}/guestbook`).catch(() => ({ entries: [] })),
        ]);
        if (!ctrl.active) return;
        const sp = (spRes && spRes.space) || {};
        st.form = {
          title: sp.title || `${curMe.name || curMe.login}'s Space`,
          tagline: sp.tagline || "",
          theme_preset: sp.theme_preset || "darkglass",
          accent_color: safeHex(sp.accent_color, "#5FA8FF"),
          bg_color: safeHex(sp.bg_color, "#0d0c0a"),
          surface_color: safeHex(sp.surface_color, "#171512"),
          text_color: safeHex(sp.text_color, "#f3efe6"),
          font_family: safeSpaceFont(sp.font_family),
          layout_mode: sp.layout_mode || "classic",
          custom_bio_md: sp.custom_bio_md || "",
          featured_media_id: sp.featured_media_id || null,
          featured_media_url: sp.featured_media_url || (sp.featured_media_id ? `/api/media/${sp.featured_media_id}` : ""),
          top_friends_text: Array.isArray(sp.top_friends_json) ? sp.top_friends_json.join(", ") : "",
          profile_song_title: sp.profile_song_title || "",
          profile_song_media_id: sp.profile_song_media_id || null,
          profile_song_media_url: sp.profile_song_media_url || (sp.profile_song_media_id ? `/api/media/${sp.profile_song_media_id}` : ""),
          visibility: sp.visibility || "public",
        };
        st.guestbook = Array.isArray(gbRes && gbRes.entries) ? gbRes.entries : [];
        st.loading = false;
        render();
      } catch (err) {
        if (!ctrl.active) return;
        st.loading = false;
        st.error = (err && err.message) || "Failed to load Personal Space";
        render();
      }
    }

    on(ctrl, containerEl, "input", (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === "space_title") st.form.title = t.value;
      else if (t.name === "tagline") st.form.tagline = t.value;
      else if (t.name === "custom_bio_md") st.form.custom_bio_md = t.value;
      else if (t.name === "accent_color") st.form.accent_color = t.value;
      else if (t.name === "bg_color") st.form.bg_color = t.value;
      else if (t.name === "surface_color") st.form.surface_color = t.value;
      else if (t.name === "text_color") st.form.text_color = t.value;
      else if (t.name === "top_friends") st.form.top_friends_text = t.value;
      else if (t.name === "profile_song_title") st.form.profile_song_title = t.value;
      else if (t.name === "gb_body") st.gbDraft = t.value;
    });

    on(ctrl, containerEl, "change", (e) => {
      const t = e.target;
      if (!t) return;
      if (t.name === "theme_preset") {
        const key = t.value;
        st.form.theme_preset = key;
        const p = SPACE_PRESETS[key];
        if (p) {
          st.form.accent_color = p.accent;
          st.form.bg_color = p.bg;
          st.form.surface_color = p.surface;
          st.form.text_color = p.text;
        }
        render();
      } else if (t.name === "font_family") {
        st.form.font_family = safeSpaceFont(t.value);
        render();
      } else if (t.name === "layout_mode") {
        st.form.layout_mode = t.value;
        render();
      } else if (t.name === "visibility") {
        st.form.visibility = t.value;
        render();
      } else if (t.getAttribute("data-role") === "space-media" && t.files && t.files[0]) {
        const file = t.files[0];
        st.uploadingMedia = true;
        render();
        const p = uploadMediaFile(file)
          .then((up) => {
            if (!ctrl.active) return;
            st.form.featured_media_id = up && up.id ? String(up.id) : null;
            st.form.featured_media_url = safeMediaUrl(up && up.url) || (up && up.id ? `/api/media/${up.id}` : "");
            st.uploadingMedia = false;
            toast("Media uploaded");
            render();
          })
          .catch((err) => {
            if (!ctrl.active) return;
            st.uploadingMedia = false;
            render();
            errToast(err);
          })
          .finally(() => {
            if (st.uploadPromise === p) st.uploadPromise = null;
          });
        st.uploadPromise = p;
      } else if (t.getAttribute("data-role") === "space-song" && t.files && t.files[0]) {
        const file = t.files[0];
        st.uploadingSong = true;
        render();
        const p = uploadMediaFile(file)
          .then((up) => {
            if (!ctrl.active) return;
            st.form.profile_song_media_id = up && up.id ? String(up.id) : null;
            st.form.profile_song_media_url = safeMediaUrl(up && up.url) || (up && up.id ? `/api/media/${up.id}` : "");
            st.uploadingSong = false;
            toast("Audio uploaded");
            render();
          })
          .catch((err) => {
            if (!ctrl.active) return;
            st.uploadingSong = false;
            render();
            errToast(err);
          })
          .finally(() => {
            if (st.songUploadPromise === p) st.songUploadPromise = null;
          });
        st.songUploadPromise = p;
      }
    });

    on(ctrl, containerEl, "submit", async (e) => {
      const form = e.target.closest("[data-sform]");
      if (!form) return;
      e.preventDefault();
      const ft = form.getAttribute("data-sform");
      const curMe = getMe();
      if (!curMe) return;

      if (ft === "space-save") {
        if (st.uploadPromise) { try { await st.uploadPromise; } catch (_) {} }
        if (st.songUploadPromise) { try { await st.songUploadPromise; } catch (_) {} }
        st.saving = true;
        render();
        try {
          const topFriends = String(st.form.top_friends_text || "")
            .split(",")
            .map((s) => cleanHandle(s))
            .filter(Boolean)
            .slice(0, 8);
          const payload = {
            title: String(st.form.title || "").trim() || `${curMe.login}'s Space`,
            tagline: String(st.form.tagline || "").trim(),
            theme_preset: st.form.theme_preset || "darkglass",
            accent_color: safeHex(st.form.accent_color, "#5FA8FF"),
            bg_color: safeHex(st.form.bg_color, "#0d0c0a"),
            surface_color: safeHex(st.form.surface_color, "#171512"),
            text_color: safeHex(st.form.text_color, "#f3efe6"),
            font_family: safeSpaceFont(st.form.font_family),
            layout_mode: st.form.layout_mode || "classic",
            custom_bio_md: String(st.form.custom_bio_md || ""),
            featured_media_id: st.form.featured_media_id || null,
            top_friends_json: topFriends,
            profile_song_title: String(st.form.profile_song_title || "").trim(),
            profile_song_media_id: st.form.profile_song_media_id || null,
            visibility: st.form.visibility || "public",
          };
          const res = await apiFetch("PUT", "/api/me/space", payload);
          if (!ctrl.active) return;
          if (res && res.space) {
            st.form.featured_media_url = res.space.featured_media_url || st.form.featured_media_url;
            st.form.profile_song_media_url = res.space.profile_song_media_url || st.form.profile_song_media_url;
          }
          st.saving = false;
          toast("Personal Space saved");
          render();
        } catch (err) {
          if (!ctrl.active) return;
          st.saving = false;
          render();
          errToast(err);
        }
      } else if (ft === "gb-post") {
        const body = String(st.gbDraft || "").trim();
        if (!body) return;
        st.gbBusy = true;
        render();
        try {
          const res = await apiFetch("POST", `/api/spaces/user/${encodeURIComponent(curMe.login)}/guestbook`, { body });
          if (!ctrl.active) return;
          if (res && res.entry) st.guestbook.unshift(res.entry);
          st.gbDraft = "";
          toast("Signed guestbook");
        } catch (err) {
          errToast(err);
        } finally {
          st.gbBusy = false;
          render();
        }
      }
    });

    on(ctrl, containerEl, "click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      const curMe = getMe();
      if (act === "sp-visit") {
        const target = btn.getAttribute("data-login");
        if (target && CTX.openUserSpace) CTX.openUserSpace(target);
      } else if (act === "gb-del" && curMe) {
        const entryId = btn.getAttribute("data-id");
        try {
          await apiFetch("DELETE", `/api/spaces/user/${encodeURIComponent(curMe.login)}/guestbook/${encodeURIComponent(entryId)}`);
          st.guestbook = st.guestbook.filter((x) => String(x.id) !== String(entryId));
          toast("Guestbook entry deleted");
          render();
        } catch (err) { errToast(err); }
      }
    });

    load();
  }

  function mountPersonalSpace(containerEl, login) {
    if (!containerEl || !login) return;
    const targetLogin = cleanHandle(login);
    if (!targetLogin) return;
    const ctrl = claimContainer(containerEl);
    const st = {
      loading: true,
      error: "",
      space: null,
      owner: null,
      profile: null,
      topFriends: [],
      guestbook: [],
      gbDraft: "",
      gbBusy: false,
    };

    function render() {
      if (!ctrl.active) return;
      if (st.loading) {
        containerEl.innerHTML = '<div class="oaw-soc-empty">Loading Personal Space…</div>';
        return;
      }
      if (st.error || !st.space) {
        containerEl.innerHTML = `<div class="oaw-soc-err">${esc(st.error || "Space not found")}</div>`;
        return;
      }
      const sp = st.space;
      const owner = st.owner || { login: targetLogin, name: targetLogin };
      const prof = st.profile || {};
      const me = getMe();
      const isOwner = !!(me && String(me.login || "").toLowerCase() === targetLogin.toLowerCase());
      const imgUrl = safeMediaUrl(sp.featured_media_url);
      const songUrl = safeMediaUrl(sp.profile_song_media_url);

      let h = `<div class="oaw-space-canvas layout-${esc(sp.layout_mode || "classic")}" style="${esc(spaceCanvasStyleAttr(sp))}">`;
      h += '<div class="oaw-space-hero">';
      h += avatar(owner.login, 54);
      h += '<div class="oaw-space-hero-text">';
      h += `<h2 class="oaw-space-title">${esc(sp.title || `${owner.name || owner.login}'s Space`)}</h2>`;
      if (sp.tagline) h += `<p class="oaw-space-tagline">${esc(sp.tagline)}</p>`;
      h += '<div class="oaw-soc-meta">';
      h += `<span><b>${esc(owner.name || owner.login)}</b> (@${esc(owner.login)})</span>`;
      if (prof.title || prof.company) {
        h += `<span class="chip i">${esc([prof.title, prof.company].filter(Boolean).join(" @ "))}</span>`;
      }
      if (prof.open_to_work) h += '<span class="chip g">Open to Work</span>';
      if (isOwner) h += `<a class="btn sm" href="#space" style="text-decoration:none;margin-left:auto">✎ Edit Space</a>`;
      h += "</div></div></div>";

      h += '<div class="oaw-space-card" id="oaw-space-social-slot"></div>';

      if (imgUrl) {
        h += `<div class="oaw-space-card"><img class="oaw-space-media" src="${esc(imgUrl)}" alt="Featured Space media"></div>`;
      }
      if (songUrl || sp.profile_song_title) {
        h += '<div class="oaw-space-card oaw-space-song">';
        if (sp.profile_song_title) h += `<div class="oaw-soc-label">♫ ${esc(sp.profile_song_title)}</div>`;
        if (songUrl) h += `<audio controls src="${esc(songUrl)}" style="width:100%;margin-top:6px"></audio>`;
        h += "</div>";
      }
      if (sp.custom_bio_md) {
        h += `<div class="oaw-space-card oaw-space-bio">${renderMd(sp.custom_bio_md)}</div>`;
      }
      if (st.topFriends.length) {
        h += '<div class="oaw-space-card"><div class="oaw-soc-label">Top Friends</div><div class="oaw-top-friends">';
        for (const tf of st.topFriends) {
          h += `<button type="button" class="oaw-top-friend" data-sact="sp-visit" data-login="${esc(tf.login)}">${avatar(tf.login, 30)}<span>@${esc(tf.login)}</span></button>`;
        }
        h += "</div></div>";
      }

      h += renderGuestbookHtml(st.guestbook, targetLogin, me, st.gbDraft, st.gbBusy);
      h += "</div>";
      containerEl.innerHTML = h;

      const socialSlot = containerEl.querySelector("#oaw-space-social-slot");
      if (socialSlot) {
        mountProfileSocialBar(Object.assign({ login: owner.login }, prof), socialSlot, { hideSpaceBtn: true });
      }
    }

    async function load() {
      st.loading = true;
      st.error = "";
      render();
      try {
        const [spRes, gbRes] = await Promise.all([
          apiFetch("GET", `/api/spaces/user/${encodeURIComponent(targetLogin)}`),
          apiFetch("GET", `/api/spaces/user/${encodeURIComponent(targetLogin)}/guestbook`).catch(() => ({ entries: [] })),
        ]);
        if (!ctrl.active) return;
        st.space = (spRes && spRes.space) || null;
        st.owner = (spRes && spRes.owner) || { login: targetLogin, name: targetLogin };
        st.profile = (spRes && spRes.profile) || {};
        st.topFriends = Array.isArray(spRes && spRes.top_friends) ? spRes.top_friends : [];
        st.guestbook = Array.isArray(gbRes && gbRes.entries) ? gbRes.entries : [];
        st.loading = false;
        render();
      } catch (err) {
        if (!ctrl.active) return;
        st.loading = false;
        st.error = (err && err.message) || "Space not found";
        render();
      }
    }

    on(ctrl, containerEl, "input", (e) => {
      if (e.target && e.target.name === "gb_body") st.gbDraft = e.target.value;
    });

    on(ctrl, containerEl, "submit", async (e) => {
      const form = e.target.closest('[data-sform="gb-post"]');
      if (!form) return;
      e.preventDefault();
      if (!requireSignIn("signing guestbook")) return;
      const body = String(st.gbDraft || "").trim();
      if (!body) return;
      st.gbBusy = true;
      render();
      try {
        const res = await apiFetch("POST", `/api/spaces/user/${encodeURIComponent(targetLogin)}/guestbook`, { body });
        if (!ctrl.active) return;
        if (res && res.entry) st.guestbook.unshift(res.entry);
        st.gbDraft = "";
        toast("Signed guestbook");
      } catch (err) {
        errToast(err);
      } finally {
        st.gbBusy = false;
        render();
      }
    });

    on(ctrl, containerEl, "click", async (e) => {
      const btn = e.target.closest("[data-sact]");
      if (!btn) return;
      const act = btn.getAttribute("data-sact");
      if (act === "sp-visit") {
        const target = btn.getAttribute("data-login");
        if (target && CTX.openUserSpace) CTX.openUserSpace(target);
      } else if (act === "gb-del") {
        const entryId = btn.getAttribute("data-id");
        try {
          await apiFetch("DELETE", `/api/spaces/user/${encodeURIComponent(targetLogin)}/guestbook/${encodeURIComponent(entryId)}`);
          st.guestbook = st.guestbook.filter((x) => String(x.id) !== String(entryId));
          toast("Guestbook entry deleted");
          render();
        } catch (err) { errToast(err); }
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
    openDmsModal,
    mountOpportunitiesView,
    openOpportunitiesModal,
    openEventsModal,
    openModQueueModal,
    mountProfileSocialBar,
    mountFriendsView,
    openFriendsModal,
    mountNetworkView,
    openNetworkModal,
    mountSpaceStudio,
    mountPersonalSpace,
    safeHttpUrl,
    safeMediaUrl,
  };

  global.OpenAWSocial = OpenAWSocial;
})(typeof window !== "undefined" ? window : globalThis);
