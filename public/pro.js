(function () {
  var CHECKOUT_API = "/api/v1/cloud/checkout";
  var params = new URLSearchParams(window.location.search);
  var emailInput = document.getElementById("pro-email");
  var errBox = document.getElementById("pro-error");
  var heroPrice = document.getElementById("hero-price");
  var heroUnit = document.getElementById("hero-unit");
  var heroBtn = document.getElementById("pro-checkout-btn");
  var billMonth = document.getElementById("bill-month");
  var billYear = document.getElementById("bill-year");
  var refBanner = document.getElementById("ref-banner");
  var billingInterval = (params.get("interval") || "").toLowerCase() === "year" ? "year" : "month";
  var refCode = (params.get("ref") || "").trim().slice(0, 64);

  if (params.get("email") && emailInput) emailInput.value = params.get("email");
  if (refCode && refBanner) {
    refBanner.textContent = "Referral tracked: @" + refCode + " (20% recurring partner credit)";
    refBanner.style.display = "block";
  }

  function updateHeroTotal() {
    var total = billingInterval === "year" ? 192 : 20;
    var suffix = billingInterval === "year" ? "/yr" : "/mo";
    if (heroPrice) heroPrice.textContent = "$" + total;
    if (heroUnit) heroUnit.textContent = billingInterval === "year" ? "/ year (2 mo free)" : "/ month";
    if (heroBtn) {
      heroBtn.textContent = "Start openAW Pro — $" + total + suffix + " →";
    }
    if (billMonth && billYear) {
      billMonth.setAttribute("aria-pressed", billingInterval === "month" ? "true" : "false");
      billYear.setAttribute("aria-pressed", billingInterval === "year" ? "true" : "false");
      billMonth.style.borderColor = billingInterval === "month" ? "var(--cyan)" : "transparent";
      billMonth.style.color = billingInterval === "month" ? "var(--cyan)" : "var(--muted)";
      billYear.style.borderColor = billingInterval === "year" ? "var(--cyan)" : "transparent";
      billYear.style.color = billingInterval === "year" ? "var(--cyan)" : "var(--muted)";
    }
  }

  if (billMonth) billMonth.addEventListener("click", function () { billingInterval = "month"; updateHeroTotal(); });
  if (billYear) billYear.addEventListener("click", function () { billingInterval = "year"; updateHeroTotal(); });
  updateHeroTotal();

  async function startCheckout(planId, btn, includeHeroOptions) {
    if (errBox) { errBox.hidden = true; errBox.textContent = ""; }
    var origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Opening Stripe Checkout…";
    try {
      var payload = {
        plan_id: planId || "openaw_pro",
        billing_interval: includeHeroOptions ? billingInterval : "month",
        utm_source: params.get("utm_source") || "openaw_pro_page",
      };
      if (refCode) payload.ref = refCode;
      var em = emailInput ? emailInput.value.trim() : "";
      if (em && em.indexOf("@") > 0) payload.email = em;
      ["agent_id", "campaign_id", "prospect_id", "utm_campaign"].forEach(function (k) {
        var v = (params.get(k) || "").trim();
        if (v) payload[k] = v;
      });
      var res = await fetch(CHECKOUT_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.checkout_url) {
        var errMsg = data.detail || (data.error && typeof data.error === "object" ? data.error.message : data.error);
        throw new Error(errMsg || ("Checkout unavailable (HTTP " + res.status + ")"));
      }
      var parsed;
      try {
        parsed = new URL(data.checkout_url);
      } catch (_) {
        throw new Error("Checkout returned an invalid redirect URL.");
      }
      if (parsed.protocol !== "https:") {
        throw new Error("Checkout returned an invalid redirect URL.");
      }
      window.location.href = parsed.href;
    } catch (e) {
      if (errBox) {
        errBox.textContent = (e && e.message) ? e.message : "Unable to start checkout right now.";
        errBox.hidden = false;
      }
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  document.querySelectorAll("[data-plan]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      startCheckout(btn.getAttribute("data-plan"), btn, btn.id === "pro-checkout-btn");
    });
  });
})();
