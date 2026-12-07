// SPDX-License-Identifier: Apache-2.0
/* Aitherium Constellation Bar — generated from the ecosystem registry by sync-catalog.
 * Zero-dependency, Shadow-DOM isolated top switcher for Aitherium & openAW web surfaces.
 * Licensed under the Apache License, Version 2.0 (embed carve-out from openAW AGPL-3.0).
 * Do not hand-edit; re-run sync-catalog to update.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return;

  var CONSTELLATION_BAR = {
  "version": 1,
  "registry": {
    "schema": 1,
    "harness_name": "awharness",
    "public_bricks": 88,
    "total_bricks": 97
  },
  "pills": [
    {
      "id": "home",
      "label": "Home",
      "href": "https://aitherium.com/",
      "hosts": [
        "aitherium.com",
        "www.aitherium.com"
      ]
    },
    {
      "id": "workspaces",
      "label": "Workspaces",
      "href": "https://app.aitherium.com/",
      "hosts": [
        "app.aitherium.com",
        "relay.aitherium.com"
      ]
    },
    {
      "id": "openaw",
      "label": "openAW",
      "href": "https://www.openaw.org/",
      "hosts": [
        "openaw.org",
        "www.openaw.org",
        "openaw-preview.aitherium.com"
      ],
      "excludePaths": [
        "/partners",
        "/discord"
      ]
    },
    {
      "id": "developers",
      "label": "Developers",
      "href": "https://developer.aitherium.com/",
      "hosts": [
        "developer.aitherium.com"
      ]
    },
    {
      "id": "partners",
      "label": "Partners",
      "href": "https://www.openaw.org/partners",
      "hosts": [
        "openaw.org",
        "www.openaw.org",
        "openaw-preview.aitherium.com"
      ],
      "matchPaths": [
        "/partners"
      ]
    },
    {
      "id": "discord",
      "label": "Discord",
      "href": "https://www.openaw.org/discord",
      "hosts": [
        "openaw.org",
        "www.openaw.org",
        "openaw-preview.aitherium.com"
      ],
      "matchPaths": [
        "/discord"
      ]
    },
    {
      "id": "shadowbroker",
      "label": "ShadowBroker",
      "href": "https://shadowbroker.aitherium.com/",
      "hosts": [
        "shadowbroker.aitherium.com"
      ]
    },
    {
      "id": "foundation",
      "label": "Foundation",
      "href": "https://aitherium.org/",
      "hosts": [
        "aitherium.org",
        "www.aitherium.org"
      ]
    }
  ],
  "aionyn": {
    "id": "aionyn",
    "label": "Aionyn Vault",
    "href": "https://aionyn.aitherium.com/",
    "hosts": [
      "aionyn.aitherium.com",
      "aionyn.com"
    ]
  }
};

  window.__AITHER_CONSTELLATION__ = CONSTELLATION_BAR;

  var HOST_ID = "aither-constellation-bar";
  var BAR_HEIGHT = "26px";

  function normHost(h) {
    return String(h || "").toLowerCase().replace(/^www\./, "");
  }

  function isActiveItem(item, host, path) {
    var nh = normHost(host);
    var hosts = item.hosts || [];
    var hostMatch = false;
    for (var i = 0; i < hosts.length; i++) {
      if (normHost(hosts[i]) === nh) {
        hostMatch = true;
        break;
      }
    }
    if (!hostMatch) return false;
    var lp = String(path || "/").toLowerCase();
    if (item.matchPaths && item.matchPaths.length) {
      for (var j = 0; j < item.matchPaths.length; j++) {
        var mp = String(item.matchPaths[j]).toLowerCase();
        if (lp === mp || lp.indexOf(mp + "/") === 0) return true;
      }
      return false;
    }
    if (item.excludePaths && item.excludePaths.length) {
      for (var k = 0; k < item.excludePaths.length; k++) {
        var ep = String(item.excludePaths[k]).toLowerCase();
        if (lp === ep || lp.indexOf(ep + "/") === 0) return false;
      }
    }
    return true;
  }

  function mount() {
    if (document.getElementById(HOST_ID)) return;
    var body = document.body;
    if (!body) return;

    var isAppShell = !!document.querySelector(".app");
    var hostEl = document.createElement("footer");
    hostEl.id = HOST_ID;
    hostEl.setAttribute("data-aither-constellation", "v2-footer");
    if (isAppShell) hostEl.setAttribute("data-app-shell", "1");
    hostEl.style.cssText = "display:block;width:100%;position:relative;z-index:10;margin:0;padding:0;line-height:1;";

    var root = hostEl.attachShadow ? hostEl.attachShadow({ mode: "open" }) : hostEl;
    var curHost = window.location ? window.location.hostname : "";
    var curPath = window.location ? window.location.pathname : "/";

    var style = document.createElement("style");
    style.textContent = [
      ":host{display:block;width:100%;box-sizing:border-box;font-family:'Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;}",
      "*{box-sizing:border-box;}",
      ".ac-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:" + BAR_HEIGHT + ";padding:4px 14px;background:#07080B;border-top:1px solid rgba(255,255,255,0.06);color:#6B7280;font-size:11px;line-height:1.2;}",
      ":host(:not([data-app-shell='1'])) .ac-foot{padding:12px 18px;flex-wrap:wrap;justify-content:center;gap:6px 14px;background:transparent;border-top:1px solid rgba(255,255,255,0.07);}",
      ".ac-left{display:flex;align-items:center;gap:2px 10px;min-width:0;flex-wrap:wrap;}",
      ".ac-mark{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;color:#7C8596;font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;font-weight:500;letter-spacing:0.05em;text-transform:uppercase;text-decoration:none;margin-right:4px;}",
      ".ac-mark:hover{color:#CBD5E1;}",
      ".ac-pills{display:inline-flex;align-items:center;gap:2px 10px;flex-wrap:wrap;min-width:0;}",
      ".ac-pill{display:inline-flex;align-items:center;flex:0 0 auto;padding:2px 0;color:#6E7789;font-size:11px;font-weight:400;text-decoration:none;white-space:nowrap;transition:color 120ms ease;}",
      ".ac-pill:hover{color:#D8DEE9;}",
      ".ac-pill:focus-visible{outline:1px solid rgba(212,175,55,0.65);outline-offset:2px;border-radius:3px;}",
      ".ac-pill.is-active{color:#B8C1D1;font-weight:500;}",
      ".ac-right{display:flex;align-items:center;flex:0 0 auto;}",
      ".ac-vault{display:inline-flex;align-items:center;gap:5px;padding:2px 0;color:#8D866B;font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;font-weight:500;text-decoration:none;white-space:nowrap;transition:color 120ms ease;}",
      ".ac-vault:hover,.ac-vault.is-active{color:#DFC472;}",
      ".ac-vault:focus-visible{outline:1px solid rgba(212,175,55,0.65);outline-offset:2px;border-radius:3px;}",
      "@media (max-width:899px){:host([data-app-shell='1']){display:none!important;}}",
      "@media (prefers-reduced-motion:reduce){.ac-pill,.ac-vault{transition:none;}}"
    ].join("");

    var nav = document.createElement("nav");
    nav.className = "ac-foot";
    nav.setAttribute("aria-label", "Aitherium ecosystem");

    var left = document.createElement("div");
    left.className = "ac-left";

    var mark = document.createElement("a");
    mark.className = "ac-mark";
    mark.href = "https://aitherium.com/";
    mark.textContent = "Aitherium";
    left.appendChild(mark);

    var pillWrap = document.createElement("div");
    pillWrap.className = "ac-pills";
    var pills = CONSTELLATION_BAR.pills || [];
    for (var i = 0; i < pills.length; i++) {
      var item = pills[i];
      var active = isActiveItem(item, curHost, curPath);
      var a = document.createElement("a");
      a.className = "ac-pill";
      a.href = item.href;
      a.textContent = item.label;
      a.setAttribute("data-pill-id", item.id);
      if (active) {
        a.classList.add("is-active");
        a.setAttribute("aria-current", "page");
      }
      pillWrap.appendChild(a);
    }
    left.appendChild(pillWrap);

    var right = document.createElement("div");
    right.className = "ac-right";
    var vaultItem = CONSTELLATION_BAR.aionyn;
    if (vaultItem) {
      var va = document.createElement("a");
      va.className = "ac-vault";
      va.href = vaultItem.href;
      va.setAttribute("data-pill-id", vaultItem.id);
      va.textContent = vaultItem.label;
      if (isActiveItem(vaultItem, curHost, curPath)) {
        va.classList.add("is-active");
        va.setAttribute("aria-current", "page");
      }
      right.appendChild(va);
    }

    nav.appendChild(left);
    nav.appendChild(right);
    root.appendChild(style);
    root.appendChild(nav);

    body.appendChild(hostEl);

    try {
      var reserveH = isAppShell && window.innerWidth > 899 ? BAR_HEIGHT : "0px";
      document.documentElement.style.setProperty("--aither-cbar-h", reserveH);
      if (isAppShell && window.addEventListener) {
        window.addEventListener("resize", function () {
          document.documentElement.style.setProperty("--aither-cbar-h", window.innerWidth > 899 ? BAR_HEIGHT : "0px");
        });
      }
    } catch (_) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();
