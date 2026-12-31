(function () {
  "use strict";

  const HW_PROFILES = {
    laptop: {
      badge: "$0 Local · No GPU Required",
      model: "AitherCore 3B (1.2 GB) + AitherBits 4B Omni",
      desc: "Runs quietly on CPU on any modern 8–16 GB Windows or Mac office laptop. Zero cloud fees, 0 bytes uploaded — toggle Smart Hybrid anytime with OpenCopilot Shield redacting PII automatically.",
      runtime: "awzeal-core (CPU)",
      cost: "$0.00 / mo",
    },
    gpu: {
      badge: "Recommended · 31.6 tok/s Local",
      model: "AitherCore 14B Spine v2.1 + Business Ops Expert (6.0 GB)",
      desc: "Hot-swaps certified 122 MB domain experts for proposals, invoices, CRM follow-ups, and AitherOne drafting right on a 12 GB RTX laptop or 16 GB+ Apple Silicon Mac.",
      runtime: "awzeal-core + MoLoRA",
      cost: "$0.00 / mo",
    },
    workstation: {
      badge: "Team Office Box Speed",
      model: "AitherZeal 35B v3 (1M ctx) / Bonsai 2.5 27B",
      desc: "Serves 2–50 staff on your office LAN behind ZeroAuthy SSO with shared AitherOne Docs, SalesCompel CRM, and Company Brain — zero per-seat SaaS tax.",
      runtime: "awzeal-core / awnix",
      cost: "$0 inference",
    },
    cloud: {
      badge: "Zero Local Hardware · 1-Click Export",
      model: "Aitherium Managed Sovereign Twin (aith.cloud)",
      desc: "Run the exact same Aither Business Desk & AitherOne workspace in your browser or thin desktop app — and export everything back to your own computer in 1 click anytime.",
      runtime: "AitherComet Managed Twin",
      cost: "$199/mo flat",
    },
  };

  const SECRET_PATTERNS = [
    /\bsk-ant-[A-Za-z0-9_-]{12,}\b/g,
    /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
    /\bAKIA[0-9A-Z]{16}\b/g,
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
    /\b\d{3}-\d{2}-\d{4}\b/g,
  ];

  function slugify(raw) {
    return (
      String(raw || "my-business")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "my-business"
    );
  }

  let selectedPlatformPrice = 0;

  function updateCalculatorAndLinks() {
    const nameEl = document.getElementById("biz-name");
    const seatsEl = document.getElementById("biz-seats");
    const planEl = document.getElementById("biz-claude-plan");
    const annEl = document.getElementById("biz-savings-annual");
    const detEl = document.getElementById("biz-savings-detail");

    const slug = slugify(nameEl ? nameEl.value : "my-business");
    const seats = Math.max(1, Number(seatsEl ? seatsEl.value : 5) || 1);
    const planPerSeat = Math.max(1, Number(planEl ? planEl.value : 30) || 30);

    const claudeMo = seats * planPerSeat;
    const savedMo = Math.max(0, claudeMo - selectedPlatformPrice);
    const savedYr = savedMo * 12;

    if (annEl) annEl.textContent = "$" + savedYr.toLocaleString() + " / yr";
    if (detEl) {
      const targetLabel =
        selectedPlatformPrice === 0 ? "$0/mo Self-Hosted" : "$" + selectedPlatformPrice + "/mo flat";
      detEl.textContent = "$" + claudeMo.toLocaleString() + "/mo Claude → " + targetLabel;
    }

    const wsLabel = document.getElementById("ws-label");
    if (wsLabel) wsLabel.textContent = slug;

    const links = {
      "ws-openaw-one": "/one?project=" + encodeURIComponent(slug),
      "cta-open-aitherone": "/one?project=" + encodeURIComponent(slug),
      "ws-servidora": "/#p=" + encodeURIComponent(slug) + "&c=__servidora__",
      "ws-sophidora": "/#p=" + encodeURIComponent(slug) + "&c=__sophidora__",
      "ws-whisperwell": "/#p=" + encodeURIComponent(slug) + "&c=__whisperwell__",
      "ws-serenehr": "/#p=" + encodeURIComponent(slug) + "&c=__serenehr__",
      "ws-hydra-ops": "/#p=" + encodeURIComponent(slug) + "&c=__hydra_ops__",
      "ws-veil-desk": "https://app.aitherium.com/?app=awcopilot&flavor=business&workspace=" + encodeURIComponent(slug),
      "ws-veil-one": "https://app.aitherium.com/workspace/one?workspace=" + encodeURIComponent(slug),
      "ws-workforce": "https://workforce.aitherium.com/?workspace=" + encodeURIComponent(slug),
    };
    for (const [id, href] of Object.entries(links)) {
      const el = document.getElementById(id);
      if (el) el.setAttribute("href", href);
    }
  }

  function previewClaudeMigration(rawText) {
    const out = document.getElementById("claude-preview-out");
    if (!out) return;
    const text = String(rawText || "").trim();
    if (!text) {
      out.textContent = "Paste or choose a Claude export file first.";
      return;
    }

    let redacted = 0;
    for (const pat of SECRET_PATTERNS) {
      const matches = text.match(pat);
      if (matches) redacted += matches.length;
    }

    let projects = 0;
    let chats = 0;
    let mcps = 0;
    let instructions = 0;

    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            if ("chat_messages" in item || "messages" in item) chats += 1;
            else projects += 1;
          }
        }
      } else if (parsed && typeof parsed === "object") {
        if (parsed.mcpServers && typeof parsed.mcpServers === "object") {
          mcps = Object.keys(parsed.mcpServers).length;
        } else {
          instructions = 1;
        }
      }
    } catch {
      instructions = 1;
    }

    out.textContent =
      "Ready for private local import (0 bytes uploaded): " +
      projects + " project(s) · " +
      chats + " conversation(s) · " +
      instructions + " instruction doc(s) · " +
      mcps + " MCP connector(s) · " +
      redacted + " sensitive token(s) auto-redacted by OpenCopilot Shield.";
  }

  document.addEventListener("DOMContentLoaded", function () {
    const platCards = Array.from(document.querySelectorAll("#platform-cards .biz-card-select"));
    const activatePlatform = function (btn) {
      platCards.forEach(function (other) {
        other.classList.remove("active");
        other.setAttribute("aria-checked", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-checked", "true");
      selectedPlatformPrice = Number(btn.getAttribute("data-price") || "0") || 0;
      updateCalculatorAndLinks();
    };
    platCards.forEach(function (btn, idx) {
      btn.addEventListener("click", function () { activatePlatform(btn); });
      btn.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const next = platCards[(idx + (e.key === "ArrowRight" ? 1 : platCards.length - 1)) % platCards.length];
        if (next) { activatePlatform(next); next.focus(); }
      });
    });

    ["biz-name", "biz-seats", "biz-claude-plan"].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("input", updateCalculatorAndLinks);
        el.addEventListener("change", updateCalculatorAndLinks);
      }
    });

    const hwTabs = Array.from(document.querySelectorAll(".biz-hw-tab"));
    const activateHwTab = function (tab) {
      const key = tab.getAttribute("data-hw") || "laptop";
      const prof = HW_PROFILES[key] || HW_PROFILES.laptop;
      hwTabs.forEach(function (t) {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      const setTxt = function (id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
      };
      setTxt("hw-badge", prof.badge);
      setTxt("hw-model", prof.model);
      setTxt("hw-desc", prof.desc);
      setTxt("hw-runtime", prof.runtime);
      setTxt("hw-cost", prof.cost);
    };
    hwTabs.forEach(function (tab, idx) {
      tab.addEventListener("click", function () { activateHwTab(tab); });
      tab.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const next = hwTabs[(idx + (e.key === "ArrowRight" ? 1 : hwTabs.length - 1)) % hwTabs.length];
        if (next) { activateHwTab(next); next.focus(); }
      });
    });

    const fileInput = document.getElementById("claude-file-input");
    const pasteBox = document.getElementById("claude-paste");
    if (fileInput && pasteBox) {
      fileInput.addEventListener("change", function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          pasteBox.value = String(reader.result || "").slice(0, 500000);
          previewClaudeMigration(pasteBox.value);
        };
        reader.readAsText(file);
      });
    }

    const previewBtn = document.getElementById("btn-preview-claude");
    if (previewBtn && pasteBox) {
      previewBtn.addEventListener("click", function () {
        previewClaudeMigration(pasteBox.value);
      });
    }

    updateCalculatorAndLinks();
  });
})();
