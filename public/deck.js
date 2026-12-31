// AitherOS Interactive Pitch Deck Controller (/deck) — zero inline scripts
const slides = Array.from(document.querySelectorAll(".slide"));
const counter = document.getElementById("slide-counter");
const progress = document.getElementById("progress-fill");
const dotsWrap = document.getElementById("deck-dots");
const prevBtn = document.getElementById("btn-prev");
const nextBtn = document.getElementById("btn-next");
const printBtn = document.getElementById("btn-print");

let idx = 0;

// Build slide indicator dots
const dots = slides.map((_, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "dot";
  b.setAttribute("aria-label", `Go to slide ${i + 1}`);
  b.addEventListener("click", () => go(i));
  if (dotsWrap) dotsWrap.appendChild(b);
  return b;
});

function go(nextIdx) {
  idx = Math.max(0, Math.min(slides.length - 1, nextIdx));
  slides.forEach((s, i) => s.classList.toggle("is-active", i === idx));
  dots.forEach((d, i) => {
    const active = i === idx;
    d.classList.toggle("is-active", active);
    if (active) d.setAttribute("aria-current", "step");
    else d.removeAttribute("aria-current");
  });
  if (prevBtn) prevBtn.disabled = idx === 0;
  if (nextBtn) nextBtn.disabled = idx === slides.length - 1;
  if (counter) counter.textContent = `${String(idx + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
  if (progress) progress.style.width = `${((idx + 1) / slides.length) * 100}%`;
  const stage = document.querySelector(".deck-stage");
  if (stage) stage.scrollTop = 0;
  try {
    history.replaceState(null, "", `#s${idx + 1}`);
  } catch {
    // ignore
  }
}

if (prevBtn) prevBtn.addEventListener("click", () => go(idx - 1));
if (nextBtn) nextBtn.addEventListener("click", () => go(idx + 1));
if (printBtn) printBtn.addEventListener("click", () => window.print());

window.addEventListener("keydown", (e) => {
  const target = e.target;
  const isInteractive = target && typeof target.closest === "function" &&
    target.closest("button, a, input, textarea, select, [contenteditable='true']");
  if (e.key === " ") {
    if (isInteractive) return;
    e.preventDefault();
    go(idx + 1);
  } else if (e.key === "ArrowRight" || e.key === "PageDown") {
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    e.preventDefault();
    go(idx + 1);
  } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    e.preventDefault();
    go(idx - 1);
  } else if (e.key === "Home") {
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    go(0);
  } else if (e.key === "End") {
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    go(slides.length - 1);
  }
});

// Mobile touch swipe navigation on slide stage
const stageEl = document.querySelector(".deck-stage");
if (stageEl) {
  let touchStartX = 0;
  let touchStartY = 0;
  stageEl.addEventListener("touchstart", (e) => {
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
  }, { passive: true });
  stageEl.addEventListener("touchend", (e) => {
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      go(dx < 0 ? idx + 1 : idx - 1);
    }
  }, { passive: true });
}

// Interactive Decision Card demo on Living Desktop slide
const cardStatus = document.getElementById("mock-card-status");
for (const btn of document.querySelectorAll("[data-card-action]")) {
  btn.addEventListener("click", () => {
    const act = btn.getAttribute("data-card-action");
    if (!cardStatus) return;
    if (act === "approve") {
      cardStatus.textContent = "✓ Approved — Aither promoted www.openaw.org/core (HTTP 200 verified, 0 cloud tokens spent).";
    } else {
      cardStatus.textContent = "⏸ Held in preview — openaw-preview.aitherium.com remains live for review.";
    }
  });
}

// Hash deep-link (#s4)
const hashMatch = /^#s(\d+)$/.exec(window.location.hash || "");
go(hashMatch ? parseInt(hashMatch[1], 10) - 1 : 0);
