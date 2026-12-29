(() => {
  const esc = (s) =>
    String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let currentFilter = "";
  let toastTimer = null;

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }

  function setStatus(el, msg, isErr = false) {
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("is-err", isErr);
  }

  async function loadConfig() {
    const res = await fetch("/api/gigs/config");
    if (!res.ok) return;
    const d = await res.json();
    const st = d.stats || {};
    const totalActivity =
      Number(st.open_gigs || 0) +
      Number(st.active_gigs || 0) +
      Number(st.delivered_gigs || 0) +
      Number(st.total_builder_payout_usd || 0) +
      Number(st.total_foundation_fee_usd || 0);
    const kpiStrip = document.querySelector(".kpi-strip");
    if (kpiStrip) kpiStrip.style.display = totalActivity > 0 ? "" : "none";
    document.getElementById("st-open").textContent = String(st.open_gigs || 0);
    document.getElementById("st-active").textContent = String(st.active_gigs || 0);
    document.getElementById("st-delivered").textContent = String(st.delivered_gigs || 0);
    document.getElementById("st-builder").textContent = `$${Number(st.total_builder_payout_usd || 0).toLocaleString()}`;
    document.getElementById("st-foundation").textContent = `$${Number(st.total_foundation_fee_usd || 0).toLocaleString()}`;

    const grid = document.getElementById("tiers-grid");
    grid.innerHTML = (d.tiers || [])
      .map((t) => {
        const featured = t.id === "app_fullstack_brick";
        return `
      <article class="tier-card${featured ? " is-featured" : ""}">
        <div class="tier-head">
          <span class="tier-turnaround">${esc(t.turnaround)}</span>
          ${featured ? `<span class="tier-badge">Recommended</span>` : ""}
        </div>
        <h3>${esc(t.name)}</h3>
        <div class="tier-price">$${esc(t.budget_usd)}<span class="tier-price-unit">${t.mode === "subscription" ? "/mo" : "fixed"}</span></div>
        <div class="split-pill">$${esc(t.builder_payout_usd)} builder (90%) · $${esc(t.foundation_fee_usd)} Foundation (10%)</div>
        <p class="tier-summary">${esc(t.summary)}</p>
        <div class="tier-foot">
          <button type="button" class="btn btn-sm" data-pick-tier="${esc(t.id)}">Post on Board</button>
          <a class="btn btn-sm btn-primary" href="https://app.aitherium.com/build" target="_blank" rel="noopener noreferrer">Stripe Checkout ↗</a>
        </div>
      </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-pick-tier]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tierId = btn.getAttribute("data-pick-tier");
        const sel = document.querySelector('#post-gig select[name="tier_id"]');
        if (sel && tierId) sel.value = tierId;
        document.getElementById("post-gig")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  async function loadGigs() {
    const listEl = document.getElementById("gigs-list");
    const q = currentFilter ? `?status=${encodeURIComponent(currentFilter)}` : "";
    const res = await fetch(`/api/gigs${q}`);
    if (!res.ok) {
      listEl.innerHTML = `<div class="gig-card"><p class="muted">Could not load gigs right now.</p></div>`;
      return;
    }
    const d = await res.json();
    const gigs = d.gigs || [];
    if (!gigs.length) {
      listEl.innerHTML = `<div class="gig-card"><p class="muted">No gigs in this view yet. Post the first build below or fund a fixed-scope build at <a href="https://app.aitherium.com/build" target="_blank" rel="noopener noreferrer">aitherium.com/build</a>.</p></div>`;
      return;
    }
    listEl.innerHTML = gigs
      .map(
        (g) => `
      <article class="gig-card" data-gig-id="${esc(g.id)}">
        <div class="gig-head">
          <span class="gig-title">${esc(g.title)}</span>
          <span class="split-pill${g.status === "open" ? " split-pill-accent" : ""}">${esc(g.status.toUpperCase())} · $${esc(g.builder_payout_usd)} builder (90%) / $${esc(g.foundation_fee_usd)} Foundation (10%)</span>
        </div>
        <div class="gig-meta">
          <span>ID: ${esc(g.id)}</span>
          <span>Brick: ${esc(g.brick_id)}</span>
          <span>Posted by: @${esc(g.posted_by_login)}</span>
          ${g.claimed_by_login ? `<span>Builder: @${esc(g.claimed_by_login)}</span>` : ""}
        </div>
        <p class="gig-brief">${esc(g.brief)}</p>
        <div class="gig-actions">
          ${g.status === "open" ? `<button type="button" class="btn btn-sm btn-primary" data-claim="${esc(g.id)}">Claim Gig (90% Payout)</button>` : ""}
          ${g.checkout_url ? `<a class="btn btn-sm" href="${esc(g.checkout_url)}" target="_blank" rel="noopener noreferrer">Stripe Checkout ↗</a>` : ""}
          ${g.repo_url ? `<a class="btn btn-sm" href="${esc(g.repo_url)}" target="_blank" rel="noopener noreferrer">GitHub Repo ↗</a>` : ""}
          ${g.pages_url ? `<a class="btn btn-sm" href="${esc(g.pages_url)}" target="_blank" rel="noopener noreferrer">Live Pages ↗</a>` : ""}
        </div>
      </article>`
      )
      .join("");

    listEl.querySelectorAll("[data-claim]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-claim");
        const r = await fetch(`/api/gigs/${encodeURIComponent(id)}/claim`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({})
        });
        const out = await r.json();
        if (!r.ok) {
          showToast(out?.error?.message || "Sign in to openaw.org first to claim this gig.");
          return;
        }
        showToast(`Claimed ${id} — 90% payout locked on delivery.`);
        await Promise.all([loadConfig(), loadGigs()]);
      });
    });
  }

  document.querySelectorAll(".chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.getAttribute("data-filter") || "";
      loadGigs();
    });
  });

  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const txt = btn.getAttribute("data-copy") || "";
      try {
        await navigator.clipboard.writeText(txt);
        showToast("Copied to clipboard");
      } catch {
        showToast(txt);
      }
    });
  });

  document.getElementById("post-gig")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("post-status");
    const fd = new FormData(e.target);
    const payload = {
      title: String(fd.get("title") || ""),
      tier_id: String(fd.get("tier_id") || "app_fullstack_brick"),
      budget_usd: Number(fd.get("budget_usd") || 299),
      brief: String(fd.get("brief") || "")
    };
    const r = await fetch("/api/gigs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (!r.ok) {
      setStatus(statusEl, d?.error?.message || "Sign in on openaw.org first to post a gig.", true);
      return;
    }
    setStatus(statusEl, `Posted ${d.gig.id} — $${d.gig.builder_payout_usd} builder (90%) / $${d.gig.foundation_fee_usd} Foundation (10%).`);
    showToast(`Posted gig ${d.gig.id}`);
    e.target.reset();
    await Promise.all([loadConfig(), loadGigs()]);
  });

  document.getElementById("builder-profile")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("profile-status");
    const fd = new FormData(e.target);
    const payload = {
      headline: String(fd.get("headline") || ""),
      github_handle: String(fd.get("github_handle") || ""),
      skills: String(fd.get("skills") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      stripe_connect_account_id: String(fd.get("stripe_connect_account_id") || "")
    };
    const r = await fetch("/api/gigs/builder/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (!r.ok) {
      setStatus(statusEl, d?.error?.message || "Sign in on openaw.org first to save your builder profile.", true);
      return;
    }
    setStatus(statusEl, `Saved profile for @${d.profile.login} (payouts_enabled=${d.profile.payouts_enabled}).`);
    showToast("Builder payout profile saved");
    await loadConfig();
  });

  loadConfig();
  loadGigs();
})();
