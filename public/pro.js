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
  var addonPlutus = document.getElementById("addon-plutus");
  var addonSB = document.getElementById("addon-shadowbroker");
  var refBanner = document.getElementById("ref-banner");
  var billingInterval = (params.get("interval") || "").toLowerCase() === "year" ? "year" : "month";
  var refCode = (params.get("ref") || "").trim().slice(0, 64);

  if (params.get("email") && emailInput) emailInput.value = params.get("email");
  if (refCode && refBanner) {
    refBanner.textContent = "Referral tracked: @" + refCode + " (20% recurring partner credit)";
    refBanner.style.display = "block";
  }

  function selectedAddons() {
    var list = [];
    if (addonPlutus && addonPlutus.checked) list.push("plutus_market_data");
    if (addonSB && addonSB.checked) list.push("shadowbroker_pro");
    return list;
  }

  function updateHeroTotal() {
    var addons = selectedAddons();
    var addonMo = addons.length === 2 ? 25 : addons.length === 1 ? 15 : 0;
    var total = billingInterval === "year" ? (192 + addonMo * 10) : (20 + addonMo);
    var suffix = billingInterval === "year" ? "/yr" : "/mo";
    if (heroPrice) heroPrice.textContent = "$" + total;
    if (heroUnit) heroUnit.textContent = billingInterval === "year" ? "/ year (2 mo free)" : "/ month";
    if (heroBtn) {
      var label = "Start openAW Pro" + (addons.length === 2 ? " + Intel Bundle" : addons.length === 1 ? " + Add-On" : "");
      heroBtn.textContent = label + " — $" + total + suffix + " →";
    }
    if (billMonth && billYear) {
      billMonth.style.borderColor = billingInterval === "month" ? "var(--cyan)" : "transparent";
      billMonth.style.color = billingInterval === "month" ? "var(--cyan)" : "var(--muted)";
      billYear.style.borderColor = billingInterval === "year" ? "var(--cyan)" : "transparent";
      billYear.style.color = billingInterval === "year" ? "var(--cyan)" : "var(--muted)";
    }
  }

  if (billMonth) billMonth.addEventListener("click", function () { billingInterval = "month"; updateHeroTotal(); });
  if (billYear) billYear.addEventListener("click", function () { billingInterval = "year"; updateHeroTotal(); });
  if (addonPlutus) addonPlutus.addEventListener("change", updateHeroTotal);
  if (addonSB) addonSB.addEventListener("change", updateHeroTotal);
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
      if (includeHeroOptions) {
        var addons = selectedAddons();
        if (addons.length) payload.addons = addons;
      }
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
