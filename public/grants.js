(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeHref(url) {
    const raw = String(url ?? "").trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    return "";
  }

  function formatCheckedStamp(isoOrDate) {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    const valid = Number.isFinite(d.getTime()) ? d : new Date();
    const y = valid.getUTCFullYear();
    const m = String(valid.getUTCMonth() + 1).padStart(2, "0");
    const day = String(valid.getUTCDate()).padStart(2, "0");
    const hh = String(valid.getUTCHours()).padStart(2, "0");
    const mm = String(valid.getUTCMinutes()).padStart(2, "0");
    return `${y}-${m}-${day} ${hh}:${mm} UTC`;
  }

  function deadlineNoticeHtml(checkedAt) {
    const stamp = formatCheckedStamp(checkedAt);
    return `<div class="gd-notice-bar"><strong>Always confirm deadline on the funder's own page</strong><span class="gd-notice-time">· checked ${esc(stamp)}</span></div>`;
  }

  function formatUsd(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "";
    return `$${Math.round(n).toLocaleString("en-US")}`;
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, opts);
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const data = ct.includes("application/json") ? await res.json() : await res.text();
    return { ok: res.ok, status: res.status, data };
  }

  const VALID_TABS = new Set(["find", "verify", "audit"]);
  const TAB_ALIASES = {
    find: "find",
    radar: "find",
    grants: "find",
    verify: "verify",
    ein: "verify",
    charity: "verify",
    audit: "audit",
    check: "audit",
    draft: "audit"
  };

  function resolveTab(target) {
    const key = String(target || "").trim().toLowerCase();
    const mapped = TAB_ALIASES[key] || key;
    return VALID_TABS.has(mapped) ? mapped : "find";
  }

  function activateTab(target, updateHash = true) {
    const tab = resolveTab(target);
    document.querySelectorAll(".gd-tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      if (on && typeof b.scrollIntoView === "function") {
        try {
          b.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
        } catch (_) {}
      }
    });
    document.querySelectorAll(".gd-mob-item[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    document.querySelectorAll(".gd-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `panel-${tab}`);
    });
    if (updateHash) {
      const nextHash = tab === "find" ? "" : `#${tab}`;
      if (location.hash !== nextHash) {
        try {
          history.replaceState(null, "", nextHash || location.pathname);
        } catch (_) {}
      }
    }
  }

  function syncTabFromHash() {
    const raw = (location.hash || "").replace(/^#/, "").trim().toLowerCase();
    activateTab(raw || "find", false);
  }

  document.querySelectorAll(".gd-tab, [data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activateTab(btn.dataset.tab, true);
      document.querySelectorAll("details.gd-apps-menu[open]").forEach((d) => d.removeAttribute("open"));
    });
  });

  document.addEventListener("click", (ev) => {
    document.querySelectorAll("details.gd-apps-menu[open]").forEach((d) => {
      if (!d.contains(ev.target)) d.removeAttribute("open");
    });
  });

  window.addEventListener("hashchange", syncTabFromHash);

  // 1. Primary Grant Finder: Search web & foundations with Ask
  const askForm = $("form-ask-grants");
  if (askForm) {
    askForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rawQ = $("inp-ask-q").value.trim();
      const out = $("out-ask-grants");
      if (!rawQ) return;
      out.innerHTML = `<div class="gd-item">Searching the web and foundation pages with Ask…</div>`;
      const query = /\b(grant|grants|funding|foundation|funders?)\b/i.test(rawQ)
        ? rawQ
        : `${rawQ} nonprofit grants funding deadlines`;
      const checkedAt = new Date().toISOString();
      try {
        const res = await apiJson("/api/search", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "X-OpenAW-CSRF": "1"
          },
          body: JSON.stringify({ query, max_results: 8, synthesize: true })
        });
        if (res.status === 401) {
          out.innerHTML = `<div class="gd-item"><div class="gd-item-title">Sign in for more free Ask grant searches</div><p class="gd-item-snippet">You've used today's guest search preview. <a href="/">Sign in free on openAW</a> to continue searching foundations and community grants.</p></div>`;
          return;
        }
        if (res.status === 402 || res.status === 429) {
          const msg = (res.data && res.data.error && res.data.error.message) || "You've reached today's free Ask search limit. Try again tomorrow or search federal grants below.";
          out.innerHTML = `<div class="gd-item">${esc(msg)}</div>`;
          return;
        }
        const d = (res.ok && res.data && typeof res.data === "object") ? res.data : {};
        const answer = String(d.answer || d.synthesis || d.summary || "").trim();
        const rawSources = Array.isArray(d.results)
          ? d.results
          : Array.isArray(d.web)
            ? d.web
            : Array.isArray(d.sources)
              ? d.sources
              : Array.isArray(d.citations)
                ? d.citations
                : [];
        if (!answer && !rawSources.length) {
          out.innerHTML = `${deadlineNoticeHtml(checkedAt)}<div class="gd-item">No web or foundation matches came back for that query right now. Try adding your city/state or cause, or check federal grants below.</div>`;
          return;
        }
        const parts = [deadlineNoticeHtml(checkedAt)];
        if (answer) {
          parts.push(
            `<div class="gd-item"><div class="gd-item-title">Summary from Ask</div><p class="gd-item-body">${esc(answer)}</p></div>`
          );
        }
        for (const s of rawSources.slice(0, 8)) {
          const href = safeHref(s.url || s.link || s.href || "");
          const title = String(s.title || s.name || href || "Grant source");
          const snippet = String(s.snippet || s.description || s.content || "").slice(0, 260);
          let host = "";
          if (href) {
            try {
              host = new URL(href).hostname.replace(/^www\./, "");
            } catch (_) {}
          }
          const titleHtml = href
            ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`
            : esc(title);
          parts.push(
            `<div class="gd-item">
              <div class="gd-item-title">${titleHtml}</div>
              ${host ? `<div class="gd-item-meta"><span class="gd-pill gd-pill-ok">Web / Foundation</span><span>${esc(host)}</span></div>` : ""}
              ${snippet ? `<p class="gd-item-snippet">${esc(snippet)}</p>` : ""}
            </div>`
          );
        }
        out.innerHTML = parts.join("");
      } catch (_) {
        out.innerHTML = `<div class="gd-item">Could not reach Ask search right now. Please try again in a moment or search federal grants below.</div>`;
      }
    });
  }

  // 2. Secondary Grant Finder: Federal Grants (Grants.gov)
  const oppsForm = $("form-opps");
  if (oppsForm) {
    oppsForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = $("inp-opp-q").value.trim();
      const elig = $("inp-opp-elig").value.trim() || "12";
      const out = $("out-opps");
      if (!q) return;
      out.innerHTML = `<div class="gd-item">Searching open federal grants on Grants.gov…</div>`;
      try {
        const res = await apiJson(
          `/api/grantdesk/opportunities?q=${encodeURIComponent(q)}&eligibility_code=${encodeURIComponent(elig)}&limit=10`
        );
        const gg = (res.data && res.data.grants_gov) || {};
        const opps = Array.isArray(gg.opportunities) ? gg.opportunities : [];
        const checkedAt = (res.data && res.data.checked_at) || gg.checked_at || new Date().toISOString();
        const notice = deadlineNoticeHtml(checkedAt);
        if (!opps.length) {
          const reason = gg.error
            ? `Federal grant feed returned an error (${gg.error}).`
            : "No close federal grant matches found for those keywords and eligibility type.";
          out.innerHTML = `${notice}<div class="gd-item">${esc(reason)} Try broader wording or use the Ask web &amp; foundations search above.</div>`;
          return;
        }
        out.innerHTML =
          notice +
          opps
            .map((o) => {
              const href = safeHref(o.url) || "https://www.grants.gov/search-grants";
              const stLow = String(o.status || "").toLowerCase();
              const statusLabel = stLow === "posted" ? "Open" : stLow === "forecasted" ? "Upcoming" : (o.status || "Open");
              const statusCls = stLow === "posted" ? "gd-pill-ok" : "gd-pill-warn";
              const closeText = o.close_date ? `Closes: ${o.close_date}` : "See funder page for deadline";
              return `
                <div class="gd-item">
                  <div class="gd-item-title"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(o.title || o.number || "Federal grant listing")}</a></div>
                  <div class="gd-item-meta">
                    <span class="gd-pill ${statusCls}">${esc(statusLabel)}</span>
                    <span>${esc(o.agency || "Federal agency")} · #${esc(o.number || "n/a")} · ${esc(closeText)}</span>
                  </div>
                </div>`;
            })
            .join("");
      } catch (_) {
        out.innerHTML = `<div class="gd-item">Could not load federal grants right now. Please try again in a moment.</div>`;
      }
    });
  }

  // 3. 1-Box Human-Checked 10-Grant List Pilot Intake
  const intakeForm = $("form-intake");
  if (intakeForm) {
    intakeForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const brief = $("inp-intake-brief").value.trim();
      const emailEl = $("inp-intake-email");
      const contactEmail = emailEl ? emailEl.value.trim() : "";
      const out = $("out-intake");
      if (brief.length < 10) {
        out.innerHTML = `<div class="gd-item">Please add a sentence about what your nonprofit does and where you work.</div>`;
        return;
      }
      out.innerHTML = `<div class="gd-item">Saving your request…</div>`;
      try {
        const res = await apiJson("/api/grantdesk/intake", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "X-OpenAW-CSRF": "1"
          },
          body: JSON.stringify({ brief, contact_email: contactEmail })
        });
        if (!res.ok || !res.data || !res.data.ok) {
          const errMsg = (res.data && res.data.error && res.data.error.message) || "Could not submit your request right now. You can also email licensing@aitherium.com directly.";
          out.innerHTML = `<div class="gd-item"><span class="gd-pill gd-pill-warn">Check input</span> ${esc(errMsg)}</div>`;
          return;
        }
        out.innerHTML = `
          <div class="gd-item">
            <div class="gd-item-title"><span class="gd-pill gd-pill-ok">Request Received</span> Confirmation #${esc(res.data.request_id)}</div>
            <p class="gd-item-snippet">${esc(res.data.message || "We received your nonprofit brief. Expected turnaround: 3 business days ($149 pilot).")}</p>
          </div>`;
        $("inp-intake-brief").value = "";
        if (emailEl) emailEl.value = "";
      } catch (_) {
        out.innerHTML = `<div class="gd-item">Connection issue while submitting. You can email your brief directly to <a href="mailto:licensing@aitherium.com?subject=GrantDesk%2010-Grant%20List%20Pilot">licensing@aitherium.com</a>.</div>`;
      }
    });
  }

  // 4. Verify Charity (EIN)
  const einForm = $("form-ein");
  if (einForm) {
    einForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const ein = $("inp-ein").value.trim();
      const out = $("out-ein");
      if (!ein) return;
      out.innerHTML = `<div class="gd-item">Checking IRS &amp; ProPublica public charity records…</div>`;
      try {
        const res = await apiJson(`/api/grantdesk/nonprofit/${encodeURIComponent(ein)}`);
        const org = res.data && res.data.organization;
        if (!org) {
          out.innerHTML = `<div class="gd-item">${esc((res.data && res.data.error) || "No nonprofit matched that 9-digit EIN.")}</div>`;
          return;
        }
        const href = safeHref(org.url);
        const titleHtml = href
          ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(org.name)}</a>`
          : esc(org.name);
        const pill = org.is_501c3
          ? `<span class="gd-pill gd-pill-ok">501(c)(3) Verified</span>`
          : `<span class="gd-pill gd-pill-warn">Tax-Exempt Subsection ${esc(org.subsection_code || "?")}</span>`;
        const financials = [
          org.latest_revenue != null ? `Latest Revenue: ${formatUsd(org.latest_revenue)}` : "",
          org.latest_assets != null ? `Assets: ${formatUsd(org.latest_assets)}` : "",
          org.ruling_date ? `IRS Ruling: ${org.ruling_date}` : "",
          `Form 990 Filings: ${org.filing_count ?? 0}`
        ]
          .filter(Boolean)
          .join(" · ");
        out.innerHTML = `
          <div class="gd-item">
            <div class="gd-item-title">${titleHtml}</div>
            <div class="gd-item-meta">${pill}<span>EIN ${esc(org.ein)} · ${esc(org.city)}, ${esc(org.state)}</span></div>
            <p class="gd-item-snippet">${esc(financials)} · Checked ${esc(formatCheckedStamp(new Date()))}</p>
          </div>`;
      } catch (_) {
        out.innerHTML = `<div class="gd-item">Could not verify that EIN right now. Please check the 9 digits and try again.</div>`;
      }
    });
  }

  // 5. Check Draft
  const auditForm = $("form-audit");
  if (auditForm) {
    auditForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const md = $("inp-audit-md").value;
      const maxW = Number($("inp-audit-words").value || 0) || null;
      const out = $("out-audit");
      out.innerHTML = `<div class="gd-item">Checking your grant draft…</div>`;
      try {
        const res = await apiJson("/api/grantdesk/audit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ draft_markdown: md, max_words: maxW })
        });
        const d = res.data || {};
        if (!res.ok || !d.ok) {
          out.innerHTML = `<div class="gd-item">${esc((d.error && d.error.message) || "Please paste at least 10 characters of draft text to check.")}</div>`;
          return;
        }
        const verdictMap = {
          READY_FOR_HUMAN_SIGN_OFF: { cls: "gd-pill-ok", label: "Ready for Final Review" },
          NEEDS_HUMAN_INPUT: { cls: "gd-pill-warn", label: "Needs Details Filled In" },
          BLOCKED: { cls: "gd-pill-bad", label: "Fix Issues Before Submitting" }
        };
        const v = verdictMap[d.verdict] || { cls: "gd-pill-warn", label: "Review Needed" };
        const piiText = d.pii_clean ? "No personal SSN, email, or phone found" : "Personal contact info or SSN detected — remove before sharing";
        out.innerHTML = `
          <div class="gd-item">
            <div class="gd-item-title"><span class="gd-pill ${v.cls}">${esc(v.label)}</span></div>
            <div class="gd-item-meta"><span>Words: ${esc(d.word_count)}${d.max_words ? ` / ${esc(d.max_words)} max` : ""}</span> · <span>Privacy check: ${esc(piiText)}</span></div>
          </div>
          ${(d.blockers || [])
            .map((b) => `<div class="gd-item"><span class="gd-pill gd-pill-bad">Must Fix</span> ${esc(b)}</div>`)
            .join("")}
          ${(d.warnings || [])
            .map((w) => `<div class="gd-item"><span class="gd-pill gd-pill-warn">Check</span> ${esc(w)}</div>`)
            .join("")}
          ${(d.applicant_data_gaps || [])
            .map((g) => `<div class="gd-item"><span class="gd-pill">Fill In</span> ${esc(g)}</div>`)
            .join("")}`;
      } catch (_) {
        out.innerHTML = `<div class="gd-item">Could not check your draft right now. Please try again.</div>`;
      }
    });
  }

  syncTabFromHash();
})();
