(function () {
  "use strict";

  const state = {
    preset: "sovereign",
    router: "local",
    client: "awdk",
    manifest: null
  };

  const els = {
    spineGrid: document.getElementById("spine-grid"),
    presetButtons: document.getElementById("preset-buttons"),
    benchRows: document.getElementById("bench-rows"),
    benchNote: document.getElementById("bench-note"),
    codeFilename: document.getElementById("code-filename"),
    codeOutput: document.getElementById("code-output"),
    codeEndpoint: document.getElementById("code-endpoint"),
    btnCopy: document.getElementById("btn-copy")
  };

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[c]);
  }

  function renderSpine(spine) {
    if (!els.spineGrid || !Array.isArray(spine)) return;
    els.spineGrid.innerHTML = spine.map((step) => `
      <div class="cp-spine-card">
        <div class="cp-spine-stage">${esc(step.stage)}</div>
        <div class="cp-spine-role">${esc(step.role)}</div>
        <div class="cp-spine-model">${esc(step.model)}</div>
        <p class="cp-spine-desc">${esc(step.purpose)}</p>
      </div>
    `).join("");
  }

  function renderPresets(presets) {
    if (!els.presetButtons || !Array.isArray(presets)) return;
    const isCloudRouter = state.router === "aitherium";
    els.presetButtons.innerHTML = presets.map((p) => {
      const badge = p.id === "byok-starter"
        ? "Zero GPU · BYOK First"
        : p.requires_byok
          ? "BYOK Optional"
          : isCloudRouter
            ? "Hosted · api.aitherium.com"
            : "100% Local · Default";
      const desc = (!p.requires_byok && p.id === "sovereign" && isCloudRouter)
        ? "Routes through Aitherium Cloud Router (api.aitherium.com) with zero third-party BYOK keys required. Switch Router Target to Local :8150 for 100% local GPU execution."
        : p.description;
      return `
      <button type="button" class="cp-preset-btn ${p.id === state.preset ? "active" : ""}" aria-pressed="${p.id === state.preset ? "true" : "false"}" data-preset="${esc(p.id)}">
        <div class="cp-preset-title">
          <span>${esc(p.label)}</span>
          <span class="cp-mono">${badge}</span>
        </div>
        <div class="cp-preset-desc">${esc(desc)}</div>
      </button>
    `;
    }).join("");

    els.presetButtons.querySelectorAll(".cp-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.preset = btn.dataset.preset || "sovereign";
        els.presetButtons.querySelectorAll(".cp-preset-btn").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        refreshConfig();
      });
    });
  }

  function renderBenchmarks(bench) {
    if (!els.benchRows || !bench) return;
    if (els.benchNote && bench.note) els.benchNote.textContent = bench.note;
    const rows = Array.isArray(bench.swe_atlas_qna) ? bench.swe_atlas_qna : [];
    els.benchRows.innerHTML = rows.map((r, idx) => {
      const savings = Number(r.avg_cost_usd) === 0
        ? "∞ ($0 local)"
        : `${Number(r.savings_vs_copilot_x).toFixed(1)}×`;
      const receipt = r.receipt_url
        ? `<a href="${esc(r.receipt_url)}" target="_blank" rel="noopener noreferrer">${esc(r.status)} ↗</a>`
        : esc(r.status);
      return `
      <tr class="${idx <= 1 ? "cp-row-hi" : ""}">
        <td><strong>${esc(r.system)}</strong><div class="cp-muted" style="font-size:11px">${esc(r.detail)}</div></td>
        <td class="cp-mono ${idx <= 1 ? "cp-ok" : ""}">${esc(r.score_label || `${Number(r.score_pct).toFixed(1)}%`)}</td>
        <td class="cp-mono">${esc(r.cost_label || `$${Number(r.avg_cost_usd).toFixed(2)}`)}</td>
        <td class="cp-mono">${esc(savings)}</td>
        <td class="cp-mono">${receipt}</td>
      </tr>
    `;
    }).join("");
  }

  async function refreshConfig() {
    if (!els.codeOutput) return;
    const qs = new URLSearchParams({
      client: state.client,
      preset: state.preset,
      router: state.router
    });
    try {
      const res = await fetch(`/api/copilot/config?${qs.toString()}`);
      const data = await res.json();
      if (els.codeFilename) els.codeFilename.textContent = data.filename || state.client;
      els.codeOutput.textContent = data.snippet || "";
      if (els.codeEndpoint) {
        els.codeEndpoint.textContent = data.endpoint || (
          state.router === "aitherium"
            ? "https://api.aitherium.com/v1"
            : state.router === "local_tls"
              ? "https://127.0.0.1:8150/v1"
              : "http://127.0.0.1:8150/v1"
        );
      }
    } catch {
      els.codeOutput.textContent = "# Failed to fetch config from /api/copilot/config";
    }
  }

  function bindControls() {
    const segBtns = Array.from(document.querySelectorAll(".cp-seg-btn"));
    segBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.classList.contains("active") ? "true" : "false");
      btn.addEventListener("click", () => {
        state.router = btn.dataset.router || "local";
        segBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        if (state.manifest && Array.isArray(state.manifest.presets)) {
          renderPresets(state.manifest.presets);
        }
        refreshConfig();
      });
    });

    const clientBtns = Array.from(document.querySelectorAll(".cp-client-btn"));
    const selectClient = (btn) => {
      state.client = btn.dataset.client || "awdk";
      clientBtns.forEach((b) => {
        const on = b === btn;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      refreshConfig();
    };
    clientBtns.forEach((btn, i) => {
      btn.addEventListener("click", () => selectClient(btn));
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const next = clientBtns[(i + (e.key === "ArrowRight" ? 1 : clientBtns.length - 1)) % clientBtns.length];
        if (next) {
          selectClient(next);
          next.focus();
        }
      });
    });

    if (els.btnCopy) {
      els.btnCopy.addEventListener("click", async () => {
        const text = els.codeOutput ? els.codeOutput.textContent : "";
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.setAttribute("readonly", "");
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand("copy");
            document.body.removeChild(ta);
            if (!ok) throw new Error("copy_failed");
          }
          els.btnCopy.textContent = "Copied";
          setTimeout(() => { els.btnCopy.textContent = "Copy"; }, 1400);
        } catch {
          els.btnCopy.textContent = "Copy failed";
        }
      });
    }
  }

  function initSavingsCalculator() {
    const seatsInput = document.getElementById("calc-seats");
    const seatsVal = document.getElementById("calc-seats-val");
    const curLabel = document.getElementById("calc-cur-label");
    const curAnnual = document.getElementById("calc-cur-annual");
    const newLabel = document.getElementById("calc-new-label");
    const newAnnual = document.getElementById("calc-new-annual");
    const savingsEl = document.getElementById("calc-savings");
    const pctEl = document.getElementById("calc-pct");
    const ctaEl = document.getElementById("calc-cta");
    if (!seatsInput || !curAnnual || !newAnnual || !savingsEl) return;

    const calc = { seats: 15, toolCost: 200, toolName: "Cursor Ultra / Claude Max", mode: "team" };
    const fmt = (n) => "$" + Math.round(n).toLocaleString("en-US");

    function update() {
      const seats = Math.max(1, Number(seatsInput.value) || 1);
      calc.seats = seats;
      const curYr = seats * calc.toolCost * 12;
      const perSeatNew = calc.mode === "sovereign" ? 0 : (seats === 1 ? 20 : 41);
      const newYr = seats * perSeatNew * 12;
      const savedYr = Math.max(0, curYr - newYr);
      const pct = curYr > 0 ? Math.round((savedYr / curYr) * 100) : 0;

      if (seatsVal) seatsVal.textContent = `${seats} ${seats === 1 ? "developer" : "developers"}`;
      if (curLabel) curLabel.textContent = `Current Spend (${seats} × $${calc.toolCost}/mo · ${calc.toolName})`;
      curAnnual.textContent = `${fmt(curYr)} / yr`;
      if (newLabel) {
        newLabel.textContent = calc.mode === "sovereign"
          ? "With Aither Fusion (Sovereign Local · $0/seat)"
          : (seats === 1 ? "With Aither Pass ($20/mo solo)" : `With Aither Fusion (${seats} × $41/mo Team Hybrid)`);
      }
      newAnnual.textContent = `${fmt(newYr)} / yr`;
      savingsEl.textContent = `${fmt(savedYr)} / yr`;
      if (pctEl) pctEl.textContent = `${pct}% lower annual AI coding spend`;
      if (ctaEl) {
        if (seats >= 25 || calc.mode === "sovereign") {
          ctaEl.href = "https://aitherium.com/contact";
          ctaEl.textContent = `Book $5k Sovereign Pilot (${seats} Devs) ↗`;
        } else if (seats <= 4) {
          ctaEl.href = "https://shop.aitherium.com/";
          ctaEl.textContent = "Start $20/mo Aither Pass ↗";
        } else {
          ctaEl.href = "https://aitherium.com/contact";
          ctaEl.textContent = `Switch ${seats} Devs to Aither Fusion ↗`;
        }
      }
    }

    seatsInput.addEventListener("input", update);
    const toolBtns = Array.from(document.querySelectorAll(".cp-calc-tool-btn"));
    toolBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.classList.contains("active") ? "true" : "false");
      btn.addEventListener("click", () => {
        calc.toolCost = Number(btn.dataset.cost) || 200;
        calc.toolName = btn.dataset.name || "Frontier Tool";
        toolBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        update();
      });
    });
    const modeBtns = Array.from(document.querySelectorAll(".cp-calc-mode-btn"));
    modeBtns.forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.classList.contains("active") ? "true" : "false");
      btn.addEventListener("click", () => {
        calc.mode = btn.dataset.mode || "team";
        modeBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        update();
      });
    });
    update();
  }

  async function init() {
    bindControls();
    initSavingsCalculator();
    try {
      const res = await fetch("/api/copilot/manifest");
      const manifest = await res.json();
      state.manifest = manifest;
      renderSpine(manifest.spine);
      renderPresets(manifest.presets);
      renderBenchmarks(manifest.benchmarks);
    } catch {
      // Fallback UI stays readable even offline
    }
    await refreshConfig();
  }

  init();
})();
