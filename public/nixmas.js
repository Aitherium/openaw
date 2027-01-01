// 25 Days of Nixmas — Interactive Advent Calendar Hub (openAW)
// Zero inline JS/CSS, strict CSP compliant.

export const JAN1_UTC_MS = Date.parse("2027-01-01T00:00:00Z");
export const DEFAULT_LAUNCH_ISO = "2027-01-01T16:00:00Z";

const state = {
  data: null,
  clockOffsetMs: 0,
  filter: "all",
  activeDayNum: null,
  rsvping: new Set(),
  countdownTimerId: null,
  lastBoundaryRefreshIso: "",
  refreshingBoundary: false,
};

let els = {};
let toastTimer = null;

function initEls() {
  if (typeof document === "undefined") {
    els = {};
    return;
  }
  els = {
    heroEyebrow: document.getElementById("hero-eyebrow"),
    heroLede: document.getElementById("hero-lede"),
    launchHeroCta: document.getElementById("launch-hero-cta"),
    previewBadge: document.getElementById("preview-badge"),
    progressLabel: document.getElementById("progress-label"),
    progressBarWrap: document.getElementById("progress-bar-wrap"),
    progressFill: document.getElementById("progress-fill"),
    serverSyncLabel: document.getElementById("server-sync-label"),
    nextUnlockKicker: document.getElementById("next-unlock-kicker"),
    nextUnlockDate: document.getElementById("next-unlock-date"),
    nextUnlockTimer: document.getElementById("next-unlock-timer"),
    nextUnlockSub: document.getElementById("next-unlock-sub"),
    launchCard: document.getElementById("launch-card"),
    launchKicker: document.getElementById("launch-kicker"),
    launchDate: document.getElementById("launch-date"),
    launchTimer: document.getElementById("launch-timer"),
    launchSub: document.getElementById("launch-sub"),
    launchSectionEyebrow: document.getElementById("launch-section-eyebrow"),
    launchSectionCta: document.getElementById("launch-section-cta"),
    grid: document.getElementById("advent-grid"),
    status: document.getElementById("nixmas-status"),
    filterButtons: Array.from(document.querySelectorAll(".filter-btn")),
    modalBackdrop: document.getElementById("day-modal-backdrop"),
    modalClose: document.getElementById("modal-close"),
    modalDayBadge: document.getElementById("modal-day-badge"),
    modalStatePill: document.getElementById("modal-state-pill"),
    modalCategory: document.getElementById("modal-category"),
    modalBody: document.getElementById("modal-body"),
    toast: document.getElementById("nixmas-toast"),
  };
}

function esc(val) {
  return String(val == null ? "" : val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHttps(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("/")) return s;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
    return "";
  }
  return "";
}

function showToast(msg) {
  if (!els.toast) return;
  els.toast.textContent = String(msg || "");
  els.toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

function serverNowMs() {
  return Date.now() + state.clockOffsetMs;
}

export function formatCountdown(targetIso, nowMs = serverNowMs()) {
  const targetMs = Date.parse(targetIso || "");
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) return "--d : --h : --m : --s";
  const diff = targetMs - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return "00d : 00h : 00m : 00s";
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(days)}d : ${pad(hours)}h : ${pad(mins)}m : ${pad(secs)}s`;
}

export function formatUtcLabel(iso) {
  const ms = Date.parse(iso || "");
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${datePart} · ${hh}:${mm} UTC`;
}

export function computeNixmasPhase(data, nowMs = serverNowMs()) {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const days = Array.isArray(data && data.days) ? data.days : [];
  const totalDays = Number((data && data.total_days) || days.length || 25);

  let timeUnlockedCount = Number((data && data.unlocked_count) || 0);
  let lockedNext = null;
  if (days.length > 0) {
    let liveUnlocked = 0;
    for (const d of days) {
      const sMs = Date.parse((d && d.starts_at) || "");
      const isTimeOpen = Number.isFinite(sMs) ? safeNow >= sMs : Boolean(d && d.time_unlocked);
      if (isTimeOpen) {
        liveUnlocked += 1;
      } else if (!lockedNext) {
        lockedNext = d;
      }
    }
    timeUnlockedCount = liveUnlocked;
  }

  const allDoorsOpen = totalDays > 0 && timeUnlockedCount >= totalDays && !lockedNext;
  const launchIso = (data && data.launch && data.launch.starts_at) || DEFAULT_LAUNCH_ISO;
  const launchMs = Date.parse(launchIso);
  const isLaunched = Boolean(
    (Number.isFinite(launchMs) && safeNow >= launchMs) ||
      (data && data.launch && data.launch.launched === true && (!Number.isFinite(launchMs) || safeNow >= launchMs))
  );
  const isJan1UtcOrLater = safeNow >= JAN1_UTC_MS;
  const isLaunchDayCountdown = !isLaunched && isJan1UtcOrLater;

  let phase = "advent";
  if (isLaunched) {
    phase = "launched";
  } else if (isLaunchDayCountdown) {
    phase = "launch-day-countdown";
  } else if (allDoorsOpen) {
    phase = "all-unlocked-pre-jan1";
  }

  const nextUnlockKicker = lockedNext ? "NEXT DOOR UNLOCKS" : "ADVENT CALENDAR";
  const nextUnlockDate = lockedNext ? formatUtcLabel(lockedNext.starts_at) : `${timeUnlockedCount} / ${totalDays} Complete`;
  const nextUnlockTimer = lockedNext ? formatCountdown(lockedNext.starts_at, safeNow) : "ALL 25 DOORS OPEN";
  const nextUnlockSub = lockedNext
    ? `Next: Day ${String(lockedNext.day).padStart(2, "0")} (${lockedNext.category}) — ${lockedNext.date_label}`
    : isLaunched
      ? "All 25 Nixmas drops are unlocked — explore every release below"
      : isLaunchDayCountdown
        ? "All 25 daily drops unlocked — HomeOS ($0 Free) launches today at 16:00 UTC"
        : "All 25 daily drops unlocked — HomeOS ($0 Free) launches Jan 1, 16:00 UTC";

  const launchKicker = isLaunched
    ? "OFFICIAL LAUNCH · LIVE NOW"
    : isLaunchDayCountdown
      ? "LAUNCHING TODAY · JAN 1"
      : "JAN 1 OFFICIAL LAUNCH";
  const launchDateLabel = isLaunched
    ? "Launched Jan 1, 2027"
    : isLaunchDayCountdown
      ? "Today · 16:00 UTC"
      : "Jan 1, 2027 · 16:00 UTC";
  const launchTimerText = isLaunched ? "LAUNCHED · LIVE NOW" : formatCountdown(launchIso, safeNow);
  const launchSub = isLaunched
    ? "HomeOS ($0 Free) is live — immutable awnix desktop, family apps & local agent"
    : isLaunchDayCountdown
      ? "HomeOS ($0 Free) launches today — Base Desktop, Family Apps & Local Agent"
      : "HomeOS ($0 Free) · Base Desktop, Family Apps & Local Agent";

  const heroEyebrow = isLaunched
    ? "LIVE NOW · LAUNCHED JAN 1, 2027 · ALL 25 DROPS OPEN"
    : isLaunchDayCountdown
      ? "LAUNCH DAY · JAN 1, 2027 · ALL 25 DROPS OPEN"
      : allDoorsOpen
        ? "ALL 25 DROPS OPEN · LAUNCH JAN 1, 2027"
        : "DEC 7 – DEC 31, 2026 · LAUNCH JAN 1, 2027";

  const heroLedeText = isLaunched
    ? "All 25 daily drops across AitherZeal 35B v3, awnix, and awzeal are unlocked — HomeOS ($0 Free) Public Beta Access + 10-Headed Hydra preview are now live."
    : isLaunchDayCountdown
      ? "All 25 daily drops across AitherZeal 35B v3, awnix, and awzeal are unlocked — HomeOS ($0 Free) Public Beta Access launches today at 16:00 UTC."
      : null;

  const heroLaunchCtaLabel = isLaunched
    ? "Get HomeOS ($0 Free) ↓"
    : isLaunchDayCountdown
      ? "Launch Day Details"
      : "Jan 1 Launch";

  const launchSectionEyebrow = isLaunched
    ? "LIVE NOW · LAUNCHED JANUARY 1, 2027"
    : isLaunchDayCountdown
      ? "LAUNCHING TODAY · JANUARY 1, 2027 · 16:00 UTC"
      : "JANUARY 1, 2027 · OFFICIAL LAUNCH";

  const launchSectionCtaLabel = isLaunched
    ? "Install HomeOS ($0 Free) →"
    : isLaunchDayCountdown
      ? "Get Started with HomeOS →"
      : "Add Launch to Calendar (.ics)";
  const launchSectionCtaHref = isLaunched || isLaunchDayCountdown ? "/start" : "/api/nixmas/calendar.ics";
  const launchSectionCtaDownload = isLaunched || isLaunchDayCountdown ? null : "25-days-of-nixmas-2026.ics";

  const needsBoundaryRefresh = Boolean(
    days.some((d) => {
      if (!d || d.time_unlocked) return false;
      const sMs = Date.parse(d.starts_at || "");
      return Number.isFinite(sMs) && safeNow >= sMs;
    })
  );

  return {
    phase,
    nowMs: safeNow,
    unlockedCount: timeUnlockedCount,
    totalDays,
    pct: totalDays > 0 ? Math.min(100, Math.round((timeUnlockedCount / totalDays) * 100)) : 0,
    allDoorsOpen,
    isJan1UtcOrLater,
    isLaunchDayCountdown,
    isLaunched,
    lockedNext,
    nextUnlockKicker,
    nextUnlockDate,
    nextUnlockTimer,
    nextUnlockSub,
    launchIso,
    launchKicker,
    launchDateLabel,
    launchTimerText,
    launchSub,
    heroEyebrow,
    heroLedeText,
    heroLaunchCtaLabel,
    launchSectionEyebrow,
    launchSectionCtaLabel,
    launchSectionCtaHref,
    launchSectionCtaDownload,
    needsBoundaryRefresh,
  };
}

export function applyNixmasPhaseToDom(doc, data, nowMs = serverNowMs()) {
  if (!doc || typeof doc.getElementById !== "function" || !data) return null;
  const p = computeNixmasPhase(data, nowMs);
  const byId = (id) => doc.getElementById(id);

  const progressLabel = byId("progress-label");
  if (progressLabel) progressLabel.textContent = `${p.unlockedCount} / ${p.totalDays} unlocked`;
  const progressBarWrap = byId("progress-bar-wrap");
  if (progressBarWrap && typeof progressBarWrap.setAttribute === "function") {
    progressBarWrap.setAttribute("aria-valuenow", String(p.unlockedCount));
  }
  const progressFill = byId("progress-fill");
  if (progressFill && progressFill.style) progressFill.style.width = `${p.pct}%`;

  const previewBadge = byId("preview-badge");
  if (previewBadge) {
    const isPreview = Boolean(data.preview_mode);
    previewBadge.textContent = isPreview ? "PREVIEW MODE" : "";
    previewBadge.hidden = !isPreview;
  }

  const heroEyebrow = byId("hero-eyebrow");
  if (heroEyebrow) heroEyebrow.textContent = p.heroEyebrow;

  const heroLede = byId("hero-lede");
  if (heroLede && p.heroLedeText) {
    heroLede.textContent = p.heroLedeText;
  }

  const launchHeroCta = byId("launch-hero-cta");
  if (launchHeroCta) {
    const ctaHref = typeof launchHeroCta.getAttribute === "function" ? String(launchHeroCta.getAttribute("href") || "") : "";
    const isExternalCta = /^https?:\/\//i.test(ctaHref);
    launchHeroCta.textContent = (p.isLaunched && isExternalCta)
      ? "Enter HomeOS Beta ($0 Free) →"
      : p.heroLaunchCtaLabel;
    if (launchHeroCta.classList && typeof launchHeroCta.classList.toggle === "function") {
      launchHeroCta.classList.toggle("btn-emerald", p.isLaunched);
    }
  }

  const nextUnlockKicker = byId("next-unlock-kicker");
  if (nextUnlockKicker) nextUnlockKicker.textContent = p.nextUnlockKicker;
  const nextUnlockDate = byId("next-unlock-date");
  if (nextUnlockDate) nextUnlockDate.textContent = p.nextUnlockDate;
  const nextUnlockTimer = byId("next-unlock-timer");
  if (nextUnlockTimer) nextUnlockTimer.textContent = p.nextUnlockTimer;
  const nextUnlockSub = byId("next-unlock-sub");
  if (nextUnlockSub) nextUnlockSub.textContent = p.nextUnlockSub;

  const launchCard = byId("launch-card");
  if (launchCard && launchCard.classList && typeof launchCard.classList.toggle === "function") {
    launchCard.classList.toggle("is-launch-day", p.isLaunchDayCountdown);
    launchCard.classList.toggle("is-launched", p.isLaunched);
  }
  const launchKicker = byId("launch-kicker");
  if (launchKicker) launchKicker.textContent = p.launchKicker;
  const launchDate = byId("launch-date");
  if (launchDate) launchDate.textContent = p.launchDateLabel;
  const launchTimer = byId("launch-timer");
  if (launchTimer) launchTimer.textContent = p.launchTimerText;
  const launchSub = byId("launch-sub");
  if (launchSub) launchSub.textContent = p.launchSub;

  const launchSectionEyebrow = byId("launch-section-eyebrow");
  if (launchSectionEyebrow) launchSectionEyebrow.textContent = p.launchSectionEyebrow;
  const launchSectionCta = byId("launch-section-cta");
  if (launchSectionCta) {
    launchSectionCta.textContent = p.launchSectionCtaLabel;
    if (typeof launchSectionCta.setAttribute === "function") {
      launchSectionCta.setAttribute("href", p.launchSectionCtaHref);
      if (p.launchSectionCtaDownload) {
        launchSectionCta.setAttribute("download", p.launchSectionCtaDownload);
      } else if (typeof launchSectionCta.removeAttribute === "function") {
        launchSectionCta.removeAttribute("download");
      }
    }
    if (launchSectionCta.classList && typeof launchSectionCta.classList.toggle === "function") {
      launchSectionCta.classList.toggle("btn-emerald", p.isLaunched);
      launchSectionCta.classList.toggle("btn-primary", p.isLaunchDayCountdown);
    }
  }

  return p;
}

function getInitialDayFromLocation() {
  if (typeof document === "undefined" || typeof window === "undefined") return null;
  const attr = document.documentElement.getAttribute("data-nixmas-day");
  if (attr && /^\d{1,2}$/.test(attr)) return Number(attr);
  const m = /^\/nixmas\/day\/(\d{1,2})\/?$/.exec(window.location.pathname || "");
  if (m) return Number(m[1]);
  return null;
}

function updateCountdowns() {
  if (!state.data || typeof document === "undefined") return;
  const now = serverNowMs();
  const phase = applyNixmasPhaseToDom(document, state.data, now);

  const modalCountdown = document.getElementById("modal-live-countdown");
  if (modalCountdown && state.activeDayNum != null) {
    const day = findDay(state.activeDayNum);
    if (day && !day.unlocked) {
      const sMs = Date.parse(day.starts_at || "");
      modalCountdown.textContent = Number.isFinite(sMs) && now >= sMs
        ? "UNLOCKED · REFRESHING"
        : formatCountdown(day.starts_at, now);
    }
  }

  if (phase && phase.needsBoundaryRefresh && !state.refreshingBoundary) {
    const marker = String(state.data.next_unlock_at || phase.unlockedCount);
    if (state.lastBoundaryRefreshIso !== marker) {
      state.lastBoundaryRefreshIso = marker;
      state.refreshingBoundary = true;
      loadNixmas().finally(() => {
        state.refreshingBoundary = false;
      });
    }
  }

  if (phase && phase.isLaunched && phase.allDoorsOpen && !phase.needsBoundaryRefresh && state.countdownTimerId) {
    clearInterval(state.countdownTimerId);
    state.countdownTimerId = null;
  }
}

function findDay(dayNum) {
  if (!state.data || !Array.isArray(state.data.days)) return null;
  return state.data.days.find((d) => Number(d.day) === Number(dayNum)) || null;
}

function renderHeroProgress() {
  if (!state.data || typeof document === "undefined") return;
  applyNixmasPhaseToDom(document, state.data, serverNowMs());
}

function renderGrid() {
  if (!els.grid || !state.data) return;
  const days = Array.isArray(state.data.days) ? state.data.days : [];
  const filtered = days.filter((d) => {
    if (state.filter === "unlocked") return Boolean(d.unlocked);
    if (state.filter === "locked") return !d.unlocked;
    return true;
  });

  if (!filtered.length) {
    const emptyMsg =
      state.filter === "locked" && days.length > 0 && days.every((d) => d.unlocked)
        ? `All ${days.length} Nixmas doors are now unlocked!`
        : `No doors match "${esc(state.filter)}" yet.`;
    els.grid.innerHTML = `<div class="grid-skeleton mono">${emptyMsg}</div>`;
    return;
  }

  let html = "";
  for (const d of filtered) {
    const numStr = String(d.day).padStart(2, "0");
    const cls = [
      "door-card",
      d.unlocked ? "is-unlocked" : "is-locked",
      d.is_today ? "is-today" : "",
      d.special ? "is-special" : "",
    ].filter(Boolean).join(" ");

    const headline = d.unlocked ? d.title : d.teaser;
    const statusLabel = d.is_today
      ? (d.unlocked ? "LIVE TODAY" : "UNLOCKS TODAY")
      : (d.unlocked ? "UNLOCKED" : (d.special ? "SPECIAL · SEALED" : "SEALED"));
    const rsvpCount = Number(d.going_count || 0) + Number(d.interested_count || 0);
    const rightMeta = rsvpCount > 0 ? `${rsvpCount} RSVP` : `s/${d.project_slug || "openaw"}`;

    html += `<button type="button" class="${cls}" data-day="${d.day}" aria-label="Day ${d.day}: ${esc(headline)}">`;
    html += `<div class="door-top"><span class="door-num">${numStr}</span><span class="door-date">${esc(d.date_label)}</span></div>`;
    html += `<div class="door-body">`;
    if (d.special) {
      html += `<span class="door-special-ribbon">★ ${esc(d.special_badge || "Special Day")}</span>`;
    }
    if (d.bonus_badge) {
      const bCls = d.bonus_status === "planned" ? "door-bonus-ribbon is-planned" : "door-bonus-ribbon";
      html += `<span class="${bCls}">+ ${esc(d.bonus_badge)}</span>`;
    }
    html += `<span class="door-cat">${esc(d.category)}</span>`;
    html += `<span class="door-title">${esc(headline)}</span>`;
    html += `</div>`;
    html += `<div class="door-foot">`;
    html += `<span class="door-state-dot">${esc(statusLabel)}</span>`;
    html += `<span>${esc(rightMeta)}</span>`;
    html += `</div>`;
    html += `</button>`;
  }

  els.grid.innerHTML = html;
}

function renderHighlightsList(items, extraClass = "") {
  const list = Array.isArray(items) ? items.map((s) => String(s || "").trim()).filter(Boolean) : [];
  if (!list.length) return "";
  const cls = extraClass ? `modal-highlights ${extraClass}` : "modal-highlights";
  let out = `<ul class="${cls}">`;
  for (const item of list) {
    const sep = item.indexOf(" — ");
    if (sep > 0) {
      const label = item.slice(0, sep).trim();
      const detail = item.slice(sep + 3).trim();
      out += `<li class="modal-hl-item"><strong>${esc(label)}</strong><span>${esc(detail)}</span></li>`;
    } else {
      out += `<li class="modal-hl-item"><span>${esc(item)}</span></li>`;
    }
  }
  out += `</ul>`;
  return out;
}

function openDayModal(dayNum, pushUrl = true) {
  const day = findDay(dayNum);
  if (!day || !els.modalBackdrop || !els.modalBody) return;
  state.activeDayNum = day.day;

  if (els.modalDayBadge) els.modalDayBadge.textContent = `DAY ${String(day.day).padStart(2, "0")} · ${day.date_label}`;
  if (els.modalCategory) els.modalCategory.textContent = day.category || "";
  if (els.modalStatePill) {
    els.modalStatePill.textContent = day.is_today
      ? (day.unlocked ? "LIVE TODAY" : "UNLOCKS TODAY")
      : (day.unlocked ? "UNLOCKED" : "SEALED");
    els.modalStatePill.className = "pill " + (day.is_today ? "pill-gold" : (day.unlocked ? "pill-emerald" : ""));
  }

  const shareUrl = `${window.location.origin}/nixmas/day/${day.day}`;
  const busy = day.event_id ? state.rsvping.has(String(day.event_id)) : false;
  const rsvp = String(day.my_rsvp || "");

  let h = "";
  if (day.special) {
    h += `<div class="modal-special-banner"><span class="pill pill-gold">★ SPECIAL DAY</span><span class="mono">${esc(day.special_badge || "Special Nixmas Celebration")}</span></div>`;
  }
  if (day.unlocked) {
    h += `<h3 id="modal-title" class="modal-title">${esc(day.title)}</h3>`;
    const vidUrl = safeHttps(day.video_url);
    const vidVert = safeHttps(day.video_vertical_url);
    const posterUrl = safeHttps(day.poster_url);
    const previewImg = safeHttps(day.preview_image);
    const primaryLoc = safeHttps(day.location_url);
    if (vidUrl) {
      h += `<div class="modal-video-wrap">`;
      h += `<video class="modal-video" controls playsinline preload="metadata"${posterUrl ? ` poster="${esc(posterUrl)}"` : ""}>`;
      h += `<source src="${esc(vidUrl)}" type="video/mp4">`;
      h += `</video>`;
      h += `<div class="modal-video-bar">`;
      h += `<span class="mono muted">Official Launch Trailer${day.video_duration ? ` · ${esc(day.video_duration)}` : ""}</span>`;
      h += `<div class="modal-video-links">`;
      h += `<a class="btn btn-sm" href="${esc(vidUrl)}" target="_blank" rel="noopener noreferrer">16:9 MP4 ↗</a>`;
      if (vidVert) {
        h += `<a class="btn btn-sm" href="${esc(vidVert)}" target="_blank" rel="noopener noreferrer">9:16 Vertical ↗</a>`;
      }
      h += `</div></div></div>`;
    } else if (previewImg) {
      const imgHref = primaryLoc || previewImg;
      h += `<a class="modal-preview-wrap" href="${esc(imgHref)}" target="_blank" rel="noopener noreferrer">`;
      h += `<img class="modal-preview-img" src="${esc(previewImg)}" alt="${esc(day.title)} preview" loading="lazy">`;
      h += `</a>`;
    }
    if (day.audio_preview && safeHttps(day.audio_preview.src)) {
      const ap = day.audio_preview;
      const aSrc = safeHttps(ap.src);
      const aCov = safeHttps(ap.cover_url);
      const aPlr = safeHttps(ap.player_url);
      h += `<div class="modal-audio-card">`;
      h += `<div class="modal-audio-top">`;
      if (aCov) {
        h += `<img class="modal-audio-cover" src="${esc(aCov)}" alt="${esc(ap.title || "Audio drop cover")}" loading="lazy">`;
      }
      h += `<div class="modal-audio-info">`;
      h += `<span class="pill pill-emerald">${esc(ap.badge || "AUDIO DROP")}</span>`;
      h += `<h4 class="modal-audio-title">${esc(ap.title || "Sovereign Audio Drop")}</h4>`;
      if (ap.subtitle) h += `<p class="modal-audio-sub mono">${esc(ap.subtitle)}</p>`;
      h += `</div></div>`;
      h += `<audio class="modal-audio-el" controls preload="metadata" src="${esc(aSrc)}"></audio>`;
      h += `<div class="modal-audio-actions">`;
      if (aPlr) {
        h += `<a class="btn btn-sm btn-primary" href="${esc(aPlr)}" target="_blank" rel="noopener noreferrer">Full Obsidian Player ↗</a>`;
      }
      h += `<a class="btn btn-sm" href="${esc(aSrc)}" download>${esc(ap.download_label || "Download MP3")} ↓</a>`;
      h += `</div></div>`;
    }
    if (day.interactive_widget === "noteg") {
      h += `<div class="modal-noteg-card" id="noteg-widget">`;
      h += `<div class="modal-noteg-head"><span class="pill pill-gold">INTERACTIVE · 1843 NOTE G</span><span class="mono muted">Ada Lovelace's Analytical Engine</span></div>`;
      h += `<div class="modal-noteg-controls">`;
      h += `<span class="mono muted">Compute Bernoulli B<sub>2n-1</sub>:</span>`;
      h += `<button type="button" class="btn btn-sm btn-primary" data-noteg-n="1">B₁ (n=1)</button>`;
      h += `<button type="button" class="btn btn-sm" data-noteg-n="2">B₃ (n=2)</button>`;
      h += `<button type="button" class="btn btn-sm" data-noteg-n="3">B₅ (n=3)</button>`;
      h += `<button type="button" class="btn btn-sm" data-noteg-n="4">B₇ (n=4)</button>`;
      h += `</div>`;
      h += `<pre class="modal-noteg-out mono" id="noteg-out">Click B₁–B₇ to execute Ada Lovelace's 1843 Note G recurrence live.</pre>`;
      h += `</div>`;
    }
    h += `<p class="modal-desc">${esc(day.description)}</p>`;
    if (primaryLoc) {
      h += `<div class="modal-primary-cta-row">`;
      h += `<a class="btn btn-primary" href="${esc(primaryLoc)}"${primaryLoc.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : ""}>${esc(day.cta_label || "Open Drop")} ↗</a>`;
      h += `</div>`;
    }
    const quickCmd = String(day.quick_cmd || "").trim();
    if (quickCmd) {
      h += `<div class="modal-cmd-bar">`;
      h += `<code class="modal-cmd-code"><span class="modal-cmd-prompt">$</span> ${esc(quickCmd)}</code>`;
      h += `<button type="button" class="btn btn-sm" data-mact="copy-cmd" data-cmd="${esc(quickCmd)}">Copy</button>`;
      h += `</div>`;
    }
    h += renderHighlightsList(day.highlights);
    const specs = Array.isArray(day.specs) ? day.specs.filter(Boolean) : [];
    if (specs.length) {
      h += `<div class="modal-specs" aria-label="Highlights">`;
      for (const s of specs) {
        h += `<span class="modal-spec-chip">${esc(s)}</span>`;
      }
      h += `</div>`;
    }
    if (day.bonus_drop && day.bonus_drop.title) {
      const bd = day.bonus_drop;
      const isPlanned = bd.status === "planned";
      const bdUrl = safeHttps(bd.url);
      h += `<div class="modal-bonus-card${isPlanned ? " is-planned" : ""}">`;
      h += `<div class="modal-bonus-head">`;
      h += `<span class="pill ${isPlanned ? "pill-warn" : "pill-emerald"}">${esc(isPlanned ? "UPCOMING / PLANNED · TARGET (NOT YET EXECUTED)" : (bd.badge || "BONUS DROP"))}</span>`;
      h += `</div>`;
      h += `<h4 class="modal-bonus-title">${esc(bd.title)}</h4>`;
      if (bd.summary) {
        h += `<p class="modal-bonus-summary">${esc(bd.summary)}</p>`;
      }
      h += renderHighlightsList(bd.highlights, "is-bonus");
      if (bdUrl) {
        h += `<div class="modal-bonus-actions"><a class="btn btn-sm ${isPlanned ? "" : "btn-emerald"}" href="${esc(bdUrl)}" target="_blank" rel="noopener noreferrer">${esc(bd.cta_label || "Open Bonus Drop")} ↗</a></div>`;
      }
      h += `</div>`;
    }
    if (day.periodic_drop && Array.isArray(day.periodic_drop.bricks) && day.periodic_drop.bricks.length) {
      const pd = day.periodic_drop;
      h += `<div class="modal-bonus-card">`;
      h += `<div class="modal-bonus-head"><span class="pill pill-emerald">${esc(pd.series || "Periodic Table of aw* Bricks")} · Ep ${Number(pd.episode || 0)}/${Number(pd.total_episodes || 22)}</span></div>`;
      const bLinks = Array.isArray(pd.brick_links) ? pd.brick_links : pd.bricks.map((b) => ({ name: b, catalog_url: `https://index.aitherium.com/catalog/#tool:${b}` }));
      h += `<div class="modal-links-list modal-periodic-chips">`;
      for (const bl of bLinks) {
        const cu = safeHttps(bl.catalog_url);
        if (cu) h += `<a class="modal-link-chip mono" href="${esc(cu)}" target="_blank" rel="noopener noreferrer">${esc(bl.name)} ↗</a>`;
      }
      if (pd.free_pack) {
        h += `<a class="modal-link-chip mono" href="https://index.aitherium.com/catalog/#pack:${encodeURIComponent(pd.free_pack)}" target="_blank" rel="noopener noreferrer">FREE PACK: ${esc(pd.free_pack)} ↗</a>`;
      }
      h += `</div>`;
      if (pd.install_cmd) {
        h += `<p class="modal-bonus-summary mono modal-periodic-cmd">pip: <code>${esc(pd.install_cmd)}</code></p>`;
      }
      if (Array.isArray(pd.a30_run_cmds) && pd.a30_run_cmds.length) {
        h += `<p class="modal-bonus-summary mono modal-periodic-cmd">ps1: <code>${esc(pd.a30_run_cmds[0])}</code> · sh: <code>${esc((pd.a30_sh_cmds && pd.a30_sh_cmds[0]) || "")}</code></p>`;
      }
      h += `</div>`;
    }
    h += `<div class="modal-meta-grid">`;
    h += `<div class="modal-meta-box"><span class="modal-meta-label">Deliverable</span><span class="modal-meta-val">${esc(day.deliverable || "Daily Nixmas Drop")}</span></div>`;
    h += `<div class="modal-meta-box"><span class="modal-meta-label">World Space</span><span class="modal-meta-val"><a href="/s/${encodeURIComponent(day.project_slug || "openaw")}" class="mono">s/${esc(day.project_slug || "openaw")} ↗</a></span></div>`;
    h += `</div>`;
    const links = Array.isArray(day.links) ? day.links : [];
    const safeLinks = links
      .map((item) => ({ label: String((item && item.label) || "").trim(), url: safeHttps(item && item.url) }))
      .filter((item) => item.label && item.url);
    if (safeLinks.length) {
      const primaryLinks = safeLinks.slice(0, 4);
      const extraLinks = safeLinks.slice(4);
      h += `<div class="modal-links">`;
      h += `<span class="modal-meta-label">Key Links &amp; Weights</span>`;
      h += `<div class="modal-links-list">`;
      for (const item of primaryLinks) {
        const ext = item.url.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : "";
        h += `<a class="modal-link-chip" href="${esc(item.url)}"${ext}>${esc(item.label)} ↗</a>`;
      }
      h += `</div>`;
      if (extraLinks.length) {
        h += `<details class="modal-links-more">`;
        h += `<summary class="mono">More links &amp; receipts (+${extraLinks.length})</summary>`;
        h += `<div class="modal-links-list">`;
        for (const item of extraLinks) {
          const ext = item.url.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : "";
          h += `<a class="modal-link-chip" href="${esc(item.url)}"${ext}>${esc(item.label)} ↗</a>`;
        }
        h += `</div></details>`;
      }
      h += `</div>`;
    }
  } else {
    h += `<h3 id="modal-title" class="modal-title">Day ${day.day} · Sealed Drop</h3>`;
    if (day.bonus_badge) {
      const isPlanned = day.bonus_status === "planned";
      h += `<div class="modal-bonus-sealed-row"><span class="pill ${isPlanned ? "pill-warn" : "pill-emerald"}">+ ${esc(day.bonus_badge)}</span></div>`;
    }
    h += `<p class="modal-desc">${esc(day.teaser)}</p>`;
    h += `<div class="modal-sealed-box">`;
    h += `<span class="modal-meta-label">Unlocks ${esc(formatUtcLabel(day.starts_at))}</span>`;
    h += `<div id="modal-live-countdown" class="modal-sealed-timer">${esc(formatCountdown(day.starts_at))}</div>`;
    h += `<span class="muted modal-sealed-note">Details, media, and drop links are withheld server-side until unlock time.</span>`;
    h += `</div>`;
  }

  if (day.event_id) {
    h += `<div class="modal-rsvp-row">`;
    if (day.unlocked) {
      h += `<button type="button" class="btn btn-sm${rsvp === "going" ? " btn-emerald" : ""}" data-mact="rsvp" data-event-id="${esc(day.event_id)}" data-status="${rsvp === "going" ? "none" : "going"}"${busy ? " disabled" : ""}>${rsvp === "going" ? "✓ Going" : "Going"} (${Number(day.going_count || 0)})</button>`;
    }
    h += `<button type="button" class="btn btn-sm${rsvp === "interested" ? " btn-primary" : ""}" data-mact="rsvp" data-event-id="${esc(day.event_id)}" data-status="${rsvp === "interested" ? "none" : "interested"}"${busy ? " disabled" : ""}>${rsvp === "interested" ? "★ Interested" : "Interested"} (${Number(day.interested_count || 0)})</button>`;
    h += `<a class="btn btn-sm" href="/api/events/${encodeURIComponent(day.event_id)}/ics" download>↓ Day .ics</a>`;
    h += `</div>`;
  }

  h += `<div class="modal-actions">`;
  const loc = safeHttps(day.location_url);
  if (day.unlocked && loc) {
    h += `<a class="btn btn-primary" href="${esc(loc)}"${loc.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : ""}>${esc(day.cta_label || "Open Drop")} ↗</a>`;
  }
  h += `<button type="button" class="btn" data-mact="copy-share" data-url="${esc(shareUrl)}">Copy Share Link</button>`;
  h += `<a class="btn" href="/api/nixmas/calendar.ics" download="25-days-of-nixmas-2026.ics">Subscribe All (.ics)</a>`;
  h += `</div>`;

  els.modalBody.innerHTML = h;
  els.modalBackdrop.hidden = false;

  const notegRoot = els.modalBody.querySelector("#noteg-widget");
  if (notegRoot) {
    const outEl = notegRoot.querySelector("#noteg-out");
    const runNoteG = (n) => {
      const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));
      const norm = ([p, q]) => {
        if (q < 0) { p = -p; q = -q; }
        const g = gcd(p, q) || 1;
        return [p / g, q / g];
      };
      const add = (a, b) => norm([a[0] * b[1] + b[0] * a[1], a[1] * b[1]]);
      const sub = (a, b) => norm([a[0] * b[1] - b[0] * a[1], a[1] * b[1]]);
      const mul = (a, b) => norm([a[0] * b[0], a[1] * b[1]]);
      const div = (a, b) => norm([a[0] * b[1], a[1] * b[0]]);
      const fmt = ([p, q]) => (q === 1 ? `${p}` : `${p}/${q}`);
      // Compute Ada's B_{2k-1} (even-index Bernoulli numbers B_2, B_4, B_6, B_8 in modern notation)
      const B = [[1, 1]];
      for (let m = 1; m <= 2 * n; m++) {
        let s = [0, 1];
        let c = 1;
        for (let k = 0; k < m; k++) {
          if (k > 0) c = (c * (m + 1 - k)) / k;
          s = add(s, mul([c, 1], B[k]));
        }
        B.push(div([-s[0], s[1]], [m + 1, 1]));
      }
      const val = B[2 * n];
      const trace = [
        `[ADA 1843 · NOTE G] n = ${n}  ->  Computing B_${2 * n - 1} (modern B_${2 * n})`,
        `V1 = 1, V2 = 2, V3 = ${n}  |  A0 = -(1/2)·(2n-1)/(2n+1) = ${fmt(div([-(2 * n - 1), 1], [2 * (2 * n + 1), 1]))}`,
        `Recurrence sum over ${n - 1} prior Bernoulli terms complete.`,
        `RESULT: B_${2 * n - 1} = ${fmt(val)}  (${(val[0] / val[1]).toFixed(8)})`
      ];
      if (outEl) outEl.textContent = trace.join("\n");
      notegRoot.querySelectorAll("[data-noteg-n]").forEach((btn) => {
        btn.classList.toggle("btn-primary", Number(btn.getAttribute("data-noteg-n")) === n);
      });
    };
    notegRoot.querySelectorAll("[data-noteg-n]").forEach((btn) => {
      btn.addEventListener("click", () => runNoteG(Number(btn.getAttribute("data-noteg-n"))));
    });
    runNoteG(1);
  }

  if (pushUrl && window.history && typeof window.history.replaceState === "function") {
    const targetPath = `/nixmas/day/${day.day}${window.location.search || ""}`;
    if (window.location.pathname + window.location.search !== targetPath) {
      window.history.replaceState({ day: day.day }, "", targetPath);
    }
  }
}

function closeDayModal() {
  if (!els.modalBackdrop) return;
  if (els.modalBody) {
    els.modalBody.querySelectorAll("video, audio").forEach((v) => {
      try { v.pause(); } catch (_) {}
    });
  }
  els.modalBackdrop.hidden = true;
  state.activeDayNum = null;
  if (window.history && typeof window.history.replaceState === "function") {
    const basePath = `/nixmas${window.location.search || ""}`;
    if (window.location.pathname !== "/nixmas") {
      window.history.replaceState({}, "", basePath);
    }
  }
}

async function handleRsvp(eventId, status) {
  if (!eventId || state.rsvping.has(eventId)) return;
  state.rsvping.add(eventId);
  if (state.activeDayNum != null) openDayModal(state.activeDayNum, false);
  try {
    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/rsvp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ status }),
    });
    if (res.status === 401) {
      showToast("Sign in on openAW to save RSVPs");
      return;
    }
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(payload.message || "Could not update RSVP");
      return;
    }
    const day = (state.data && state.data.days || []).find((d) => String(d.event_id) === String(eventId));
    if (day) {
      day.going_count = Number(payload.going_count || 0);
      day.interested_count = Number(payload.interested_count || 0);
      day.my_rsvp = String(payload.my_rsvp || "");
    }
    renderGrid();
    showToast(status === "none" ? "RSVP cleared" : `Marked as ${status}`);
  } catch {
    showToast("Network error updating RSVP");
  } finally {
    state.rsvping.delete(eventId);
    if (state.activeDayNum != null) openDayModal(state.activeDayNum, false);
  }
}

async function loadNixmas() {
  const qs = new URLSearchParams(window.location.search);
  const apiUrl = qs.get("preview") === "1" ? "/api/nixmas?preview=1" : "/api/nixmas";
  try {
    const res = await fetch(apiUrl, { credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (els.status) {
        els.status.textContent = data.message || `Failed to load Nixmas schedule (HTTP ${res.status})`;
        els.status.hidden = false;
      }
      if (res.status === 403 && apiUrl.includes("preview=1")) {
        const fallbackRes = await fetch("/api/nixmas", { credentials: "same-origin" });
        if (fallbackRes.ok) {
          state.data = await fallbackRes.json();
        }
      }
      if (!state.data) return;
    } else {
      state.data = data;
    }

    const srvMs = Date.parse(state.data.server_now || "");
    if (Number.isFinite(srvMs)) {
      state.clockOffsetMs = srvMs - Date.now();
    }

    renderHeroProgress();
    renderGrid();
    updateCountdowns();

    const initialDay = getInitialDayFromLocation();
    if (initialDay != null) {
      openDayModal(initialDay, false);
    }
  } catch {
    if (els.status) {
      els.status.textContent = "Unable to reach /api/nixmas right now. Please refresh.";
      els.status.hidden = false;
    }
  }
}

function bootNixmas() {
  initEls();

  // Event delegation
  if (els.grid) {
    els.grid.addEventListener("click", (e) => {
      const card = e.target.closest("[data-day]");
      if (!card) return;
      const dayNum = Number(card.getAttribute("data-day"));
      if (Number.isInteger(dayNum)) openDayModal(dayNum, true);
    });
  }

  for (const btn of els.filterButtons || []) {
    btn.addEventListener("click", () => {
      const nextFilter = btn.getAttribute("data-filter") || "all";
      state.filter = nextFilter;
      for (const b of els.filterButtons) {
        b.classList.toggle("is-active", b === btn);
      }
      renderGrid();
    });
  }

  if (els.modalClose) {
    els.modalClose.addEventListener("click", closeDayModal);
  }

  if (els.modalBackdrop) {
    els.modalBackdrop.addEventListener("click", (e) => {
      if (e.target === els.modalBackdrop) closeDayModal();
    });
  }

  if (els.modalBody) {
    els.modalBody.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-mact]");
      if (!btn) return;
      const act = btn.getAttribute("data-mact");
      if (act === "copy-share") {
        const url = btn.getAttribute("data-url") || window.location.href;
        try {
          await navigator.clipboard.writeText(url);
          showToast("Share link copied");
        } catch {
          showToast(url);
        }
      } else if (act === "copy-cmd") {
        const cmd = btn.getAttribute("data-cmd") || "";
        if (!cmd) return;
        try {
          await navigator.clipboard.writeText(cmd);
          showToast("Install command copied");
        } catch {
          showToast(cmd);
        }
      } else if (act === "rsvp") {
        const evId = btn.getAttribute("data-event-id");
        const status = btn.getAttribute("data-status") || "interested";
        handleRsvp(evId, status);
      }
    });
  }

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-open-day]");
    if (!trigger) return;
    const dayNum = Number(trigger.getAttribute("data-open-day"));
    if (Number.isInteger(dayNum)) openDayModal(dayNum, true);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.activeDayNum != null) {
      closeDayModal();
    }
  });

  initBetaIssueForm();
  state.countdownTimerId = setInterval(updateCountdowns, 1000);
  loadNixmas();
}

function initBetaIssueForm() {
  const form = document.getElementById("nixmas-beta-issue-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("beta-issue-submit");
    const st = document.getElementById("beta-issue-status");
    const titleEl = document.getElementById("beta-issue-title");
    const descEl = document.getElementById("beta-issue-desc");
    const surfaceEl = document.getElementById("beta-issue-surface");
    const emailEl = document.getElementById("beta-issue-email");
    const title = titleEl ? titleEl.value.trim() : "";
    const desc = descEl ? descEl.value.trim() : "";
    const surface = (surfaceEl ? surfaceEl.value.trim() : "") || "HomeOS Beta";
    const email = emailEl ? emailEl.value.trim() : "";
    if (!title || !desc) return;
    if (btn) btn.disabled = true;
    if (st) {
      st.style.color = "#70DDB1";
      st.textContent = "Submitting...";
    }
    try {
      const r = await fetch("https://support-edge.aitherium.com/v1/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "bug",
          subject: `[Beta · ${surface}] ${title}`,
          message: desc,
          email,
          page: window.location.href,
          context: { surface, program: "homeos-beta-nixmas" },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ref) {
        if (st) {
          st.style.color = "#70DDB1";
          st.textContent = `Received! Ref: ${j.ref}`;
        }
        form.reset();
        showToast(`Beta issue submitted (${j.ref})`);
      } else if (st) {
        st.style.color = "#F59E0B";
        st.textContent = `Could not reach edge (${r.status}) — use Open on GitHub.`;
      }
    } catch {
      if (st) {
        st.style.color = "#F59E0B";
        st.textContent = "Offline — use Open on GitHub.";
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  bootNixmas();
}
