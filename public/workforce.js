// public/workforce.js — Interactive openAW Workforce & BusinessPilot (Free Open-Source Tier)
(function () {
  "use strict";

  const state = {
    manifest: null,
    department: "all",
    includeStarters: false,
    query: "",
    activeEngineId: "marketing",
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (Array.isArray(children)) {
      for (const c of children) {
        if (c == null) continue;
        node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      }
    }
    return node;
  }

  function copyText(text, btn) {
    if (!navigator.clipboard || !text) return;
    navigator.clipboard.writeText(text).then(function () {
      if (!btn) return;
      const orig = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(function () { btn.textContent = orig; }, 1400);
    }).catch(function () {});
  }

  function filteredPacks() {
    if (!state.manifest) return [];
    const base = state.includeStarters
      ? (state.manifest.packs || []).concat(state.manifest.starter_packs || [])
      : (state.manifest.packs || []);
    const dept = state.department;
    const q = state.query.trim().toLowerCase();
    return base.filter(function (p) {
      if (dept !== "all" && p.department !== dept) return false;
      if (!q) return true;
      const hay = [p.id, p.name, p.role, p.department_label, p.description, p.skill].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  function openPackModal(pack) {
    const backdrop = document.getElementById("wf-modal-backdrop");
    const body = document.getElementById("wf-modal-body");
    const title = document.getElementById("wf-modal-title");
    if (!backdrop || !body || !title) return;

    title.textContent = pack.name + " — " + pack.role;
    body.innerHTML = "";

    body.appendChild(el("p", { className: "wf-muted", text: pack.description }));

    const dl = el("dl", { className: "wf-kv" }, [
      el("dt", { text: "Schema" }),
      el("dd", { text: pack.api_version + " · " + pack.kind + " (" + pack.principal_class + ")" }),
      el("dt", { text: "Department" }),
      el("dd", { text: pack.department_label }),
      el("dt", { text: "Primary Skill" }),
      el("dd", { text: pack.skill }),
      el("dt", { text: "Capabilities" }),
      el("dd", { text: (pack.capabilities || []).join(", ") }),
      el("dt", { text: "Safety Gates" }),
      el("dd", { text: "Default-unverified auth · Mandatory case_log for writes · Human Decision Card gate" }),
      el("dt", { text: "Compilers" }),
      el("dd", { text: (pack.compilers || []).join(" · ") }),
      el("dt", { text: "Manifest Path" }),
      el("dd", { text: pack.manifest_path }),
    ]);
    body.appendChild(dl);

    const pre = el("pre", { className: "wf-pre", style: "margin-top:14px", text: pack.install_cmd });
    body.appendChild(pre);

    const copyBtn = el("button", {
      type: "button",
      className: "wf-btn wf-btn-primary",
      text: "Copy Hire Command",
      onClick: function () { copyText(pack.install_cmd, copyBtn); },
    });
    const ghLink = el("a", {
      className: "wf-btn",
      href: pack.github_url,
      target: "_blank",
      rel: "noopener noreferrer",
      text: "Inspect YAML on GitHub ↗",
    });
    const apiLink = el("a", {
      className: "wf-btn",
      href: "/api/workforce/packs/" + encodeURIComponent(pack.id),
      target: "_blank",
      rel: "noopener noreferrer",
      text: "JSON Manifest",
    });
    const agyLink = pack.agy_url
      ? el("a", {
          className: "wf-btn",
          href: pack.agy_url,
          target: "_blank",
          rel: "noopener noreferrer",
          text: "Open AGY Workbench ↗",
        })
      : null;
    const a2aLink = pack.a2a_card_url && pack.visibility !== "private"
      ? el("a", {
          className: "wf-btn",
          href: pack.a2a_card_url,
          target: "_blank",
          rel: "noopener noreferrer",
          text: "A2A Card",
        })
      : el("span", { className: "wf-tag", text: "Owner-Private A2A" });
    body.appendChild(el("div", { className: "wf-ctas", style: "margin-top:14px" }, [copyBtn, agyLink, a2aLink, ghLink, apiLink]));

    backdrop.hidden = false;
  }

  function closePackModal() {
    const backdrop = document.getElementById("wf-modal-backdrop");
    if (backdrop) backdrop.hidden = true;
  }

  function renderPills() {
    const host = document.getElementById("wf-dept-pills");
    if (!host || !state.manifest) return;
    host.innerHTML = "";
    const depts = [{ id: "all", label: "All Personas" }].concat(state.manifest.departments || []);
    if (state.includeStarters) {
      depts.push({ id: "starter", label: "Starter Templates" });
    }
    depts.forEach(function (d) {
      const btn = el("button", {
        type: "button",
        className: "wf-pill" + (state.department === d.id ? " active" : ""),
        text: d.label,
        onClick: function () {
          state.department = d.id;
          renderPills();
          renderPacks();
        },
      });
      host.appendChild(btn);
    });
  }

  function renderPacks() {
    const grid = document.getElementById("wf-pack-grid");
    const countEl = document.getElementById("wf-pack-count");
    if (!grid) return;
    const packs = filteredPacks();
    if (countEl) {
      countEl.textContent = "Showing " + packs.length + " open-source workforce/v1 pack" + (packs.length === 1 ? "" : "s");
    }
    grid.innerHTML = "";
    if (!packs.length) {
      grid.appendChild(el("p", { className: "wf-muted", text: "No packs matched your filter." }));
      return;
    }
    packs.forEach(function (pack) {
      const inspectBtn = el("button", {
        type: "button",
        className: "wf-btn",
        text: "Inspect Pack",
        onClick: function () { openPackModal(pack); },
      });
      const hireBtn = el("button", {
        type: "button",
        className: "wf-btn wf-btn-primary",
        text: pack.install_cmd,
        title: "Copy " + pack.install_cmd,
        onClick: function () { copyText(pack.install_cmd, hireBtn); },
      });
      const agyLink = pack.agy_url
        ? el("a", {
            href: pack.agy_url,
            target: "_blank",
            rel: "noopener noreferrer",
            style: "font-size:12.5px;font-weight:600",
            text: "Open AGY Workbench ↗",
          })
        : null;
      const a2aLink = pack.a2a_card_url && pack.visibility !== "private"
        ? el("a", {
            href: pack.a2a_card_url,
            target: "_blank",
            rel: "noopener noreferrer",
            style: "font-size:12.5px;font-weight:600",
            text: "A2A Card",
          })
        : el("span", { className: "wf-tag", text: "Private" });
      const ghLink = el("a", {
        href: pack.github_url,
        target: "_blank",
        rel: "noopener noreferrer",
        style: "font-size:12.5px;font-weight:600",
        text: "YAML ↗",
      });
      const card = el("article", { className: "wf-card", "data-pack-id": pack.id }, [
        el("div", { className: "wf-card-top" }, [
          el("div", null, [
            el("h3", { className: "wf-card-name", text: pack.name }),
            el("div", { className: "wf-card-role", text: pack.role }),
          ]),
          el("span", { className: "wf-tag wf-tag-free", text: pack.starter ? "Starter" : "Self-Host · v1" }),
        ]),
        el("p", { className: "wf-card-desc", text: pack.description }),
        el("div", { className: "wf-card-meta" }, [
          el("span", { className: "wf-tag", text: pack.department_label }),
          el("span", { className: "wf-tag", text: pack.skill }),
        ]),
        el("div", { className: "wf-card-actions" }, [hireBtn, inspectBtn, agyLink, a2aLink, ghLink]),
      ]);
      grid.appendChild(card);
    });
  }

  function renderBusinessPilot() {
    const bp = state.manifest && state.manifest.business_pilot;
    if (!bp) return;

    const loopHost = document.getElementById("wf-loop-stages");
    if (loopHost) {
      loopHost.innerHTML = "";
      (bp.loop_stages || []).forEach(function (st) {
        loopHost.appendChild(
          el("article", { className: "wf-stage" }, [
            el("div", { className: "wf-stage-step", text: "STAGE 0" + st.step + " · " + st.mode.toUpperCase() }),
            el("h3", { text: st.title }),
            el("p", { text: st.summary }),
            el("div", { className: "wf-card-meta" }, (st.lead_agents || []).map(function (a) {
              return el("span", { className: "wf-tag", text: "@" + a });
            })),
          ])
        );
      });
    }

    const listHost = document.getElementById("wf-engine-list");
    const detailHost = document.getElementById("wf-engine-detail");
    if (!listHost || !detailHost) return;

    function drawEngine() {
      const engines = bp.engines || [];
      const active = engines.find(function (e) { return e.id === state.activeEngineId; }) || engines[0];
      listHost.innerHTML = "";
      engines.forEach(function (eng) {
        const isOn = Boolean(active && eng.id === active.id);
        const btn = el("button", {
          type: "button",
          role: "tab",
          "aria-selected": isOn ? "true" : "false",
          className: "wf-engine-btn" + (isOn ? " active" : ""),
          onClick: function () {
            state.activeEngineId = eng.id;
            drawEngine();
          },
        }, [
          el("span", { text: eng.name }),
          el("span", { className: "wf-tag", text: eng.gated_actions.length ? eng.gated_actions.length + " gated" : "read-only" }),
        ]);
        listHost.appendChild(btn);
      });

      if (!active) return;
      detailHost.innerHTML = "";
      detailHost.appendChild(el("h3", { text: active.name + " Engine" }));
      detailHost.appendChild(el("dl", { className: "wf-kv" }, [
        el("dt", { text: "Lead Personas" }),
        el("dd", { text: (active.owner_agents || []).map(function (a) { return "@" + a; }).join(", ") }),
        el("dt", { text: "Zero-Noise Precheck" }),
        el("dd", { text: active.precheck }),
        el("dt", { text: "Decision Card Gate" }),
        el("dd", { text: active.approval_gate }),
        el("dt", { text: "Gated Write Actions" }),
        el("dd", { text: active.gated_actions.length ? active.gated_actions.join(", ") : "None (read-only local digest)" }),
      ]));
    }
    drawEngine();

    const cliHost = document.getElementById("wf-cli-grid");
    if (cliHost) {
      cliHost.innerHTML = "";
      (bp.cli_quickstart || []).forEach(function (item) {
        const copyBtn = el("button", {
          type: "button",
          className: "wf-btn",
          text: "Copy",
          onClick: function () { copyText(item.cmd, copyBtn); },
        });
        cliHost.appendChild(
          el("div", { className: "wf-cli-card" }, [
            el("div", { className: "wf-card-top" }, [
              el("strong", { text: item.step + ". " + item.label }),
              copyBtn,
            ]),
            el("pre", { className: "wf-pre", text: item.cmd }),
          ])
        );
      });
    }
  }

  async function init() {
    const searchInput = document.getElementById("wf-search");
    if (searchInput) {
      searchInput.addEventListener("input", function (ev) {
        state.query = ev.target.value || "";
        renderPacks();
      });
    }
    const starterToggle = document.getElementById("wf-include-starters");
    if (starterToggle) {
      starterToggle.addEventListener("change", function (ev) {
        state.includeStarters = Boolean(ev.target.checked);
        if (!state.includeStarters && state.department === "starter") {
          state.department = "all";
        }
        renderPills();
        renderPacks();
      });
    }
    const closeBtn = document.getElementById("wf-modal-close");
    if (closeBtn) closeBtn.addEventListener("click", closePackModal);

    function syncProvisionBuilder() {
      const presetEl = document.getElementById("wf-preset-select");
      const modeEl = document.getElementById("wf-mode-select");
      const roomEl = document.getElementById("wf-room-slug");
      const preEl = document.getElementById("wf-provision-cmd");
      const linkEl = document.getElementById("wf-bundle-link");
      if (!presetEl || !modeEl || !roomEl || !preEl) return;
      const preset = presetEl.value || "all_12";
      const mode = modeEl.value || "local_twin";
      const slug = (roomEl.value || "my-company").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-") || "my-company";
      const target = preset === "all_12" ? "all" : "--team " + preset;
      const modeFlag = mode && mode !== "local_twin" ? " --mode " + mode : "";
      preEl.textContent = "adk hire " + target + " --room " + slug + modeFlag;
      if (linkEl) {
        linkEl.setAttribute("href", "/api/workforce/bundle?preset=" + encodeURIComponent(preset) + "&mode=" + encodeURIComponent(mode) + "&room=" + encodeURIComponent(slug));
      }
    }
    ["wf-preset-select", "wf-mode-select", "wf-room-slug"].forEach(function (id) {
      const node = document.getElementById(id);
      if (node) {
        node.addEventListener("change", syncProvisionBuilder);
        node.addEventListener("input", syncProvisionBuilder);
      }
    });
    const copyProvBtn = document.getElementById("wf-copy-provision");
    if (copyProvBtn) {
      copyProvBtn.addEventListener("click", function () {
        const preEl = document.getElementById("wf-provision-cmd");
        if (preEl) copyText(preEl.textContent || "", copyProvBtn);
      });
    }
    syncProvisionBuilder();
    const backdrop = document.getElementById("wf-modal-backdrop");
    if (backdrop) {
      backdrop.addEventListener("click", function (ev) {
        if (ev.target === backdrop) closePackModal();
      });
    }
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") closePackModal();
    });

    try {
      const res = await fetch("/api/workforce", { headers: { Accept: "application/json" } });
      if (!res.ok) return;
      state.manifest = await res.json();
      renderPills();
      renderPacks();
      renderBusinessPilot();
    } catch (_) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
