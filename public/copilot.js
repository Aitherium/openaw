(function () {
  "use strict";

  const state = {
    preset: "balanced",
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
    els.presetButtons.innerHTML = presets.map((p) => `
      <button type="button" class="cp-preset-btn ${p.id === state.preset ? "active" : ""}" data-preset="${esc(p.id)}">
        <div class="cp-preset-title">
          <span>${esc(p.label)}</span>
          <span class="cp-mono">${p.requires_byok ? "BYOK Optional" : "100% Local"}</span>
        </div>
        <div class="cp-preset-desc">${esc(p.description)}</div>
      </button>
    `).join("");

    els.presetButtons.querySelectorAll(".cp-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.preset = btn.dataset.preset || "balanced";
        els.presetButtons.querySelectorAll(".cp-preset-btn").forEach((b) => b.classList.toggle("active", b === btn));
        refreshConfig();
      });
    });
  }

  function renderBenchmarks(bench) {
    if (!els.benchRows || !bench) return;
    if (els.benchNote && bench.note) els.benchNote.textContent = bench.note;
    const rows = Array.isArray(bench.swe_atlas_qna) ? bench.swe_atlas_qna : [];
    els.benchRows.innerHTML = rows.map((r, idx) => `
      <tr class="${idx === 0 ? "cp-row-hi" : ""}">
        <td><strong>${esc(r.system)}</strong><div class="cp-muted" style="font-size:11px">${esc(r.detail)}</div></td>
        <td class="cp-mono ${idx === 0 ? "cp-ok" : ""}">${Number(r.score_pct).toFixed(1)}%</td>
        <td class="cp-mono">$${Number(r.avg_cost_usd).toFixed(2)}</td>
        <td class="cp-mono">${Number(r.savings_vs_copilot_x).toFixed(1)}×</td>
        <td class="cp-mono">${esc(r.status)}</td>
      </tr>
    `).join("");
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
        els.codeEndpoint.textContent = state.router === "aitherium"
          ? "https://api.aitherium.com/v1"
          : "http://127.0.0.1:8150/v1";
      }
    } catch {
      els.codeOutput.textContent = "# Failed to fetch config from /api/copilot/config";
    }
  }

  function bindControls() {
    document.querySelectorAll(".cp-seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.router = btn.dataset.router || "local";
        document.querySelectorAll(".cp-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        refreshConfig();
      });
    });

    document.querySelectorAll(".cp-client-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.client = btn.dataset.client || "awdk";
        document.querySelectorAll(".cp-client-btn").forEach((b) => b.classList.toggle("active", b === btn));
        refreshConfig();
      });
    });

    if (els.btnCopy) {
      els.btnCopy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(els.codeOutput ? els.codeOutput.textContent : "");
          els.btnCopy.textContent = "Copied";
          setTimeout(() => { els.btnCopy.textContent = "Copy"; }, 1400);
        } catch {
          els.btnCopy.textContent = "Copy failed";
        }
      });
    }
  }

  async function init() {
    bindControls();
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
