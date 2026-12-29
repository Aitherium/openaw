// SPDX-License-Identifier: Apache-2.0
/* Aitherium Constellation Bar — generated from the ecosystem registry by sync-catalog.
 * Zero-dependency, Shadow-DOM isolated top switcher for Aitherium & openAW web surfaces.
 * Licensed under the Apache License, Version 2.0 (embed carve-out from openAW AGPL-3.0).
 * Do not hand-edit; re-run sync-catalog to update.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return;

  // Never render the Aitherium bottom navigation bar on openAW surfaces — keep openAW users inside openAW.
  var __oawHost = String((window.location && window.location.hostname) || "").toLowerCase();
  if (__oawHost === "openaw.org" || __oawHost === "www.openaw.org" || __oawHost === "openaw-preview.aitherium.com") {
    try {
      var __existingBar = document.getElementById("aither-constellation-bar");
      if (__existingBar && __existingBar.parentNode) __existingBar.parentNode.removeChild(__existingBar);
      if (document.documentElement && document.documentElement.style) {
        document.documentElement.style.setProperty("--aither-cbar-h", "0px");
      }
    } catch (_) {}
    return;
  }

  var CONSTELLATION_BAR = {
  "version": 1,
  "registry": {
    "schema": 1,
    "harness_name": "awharness",
    "public_bricks": 92,
    "total_bricks": 107
  },
  "pills": [
    {
      "id": "home",
      "label": "Home",
      "href": "https://aitherium.com/",
      "hosts": [
        "aitherium.com",
        "www.aitherium.com"
      ],
      "excludePaths": [
        "/os"
      ]
    },
    {
      "id": "aitheros",
      "label": "AitherOS",
      "href": "https://aitherium.io/",
      "hosts": [
        "aitherium.io",
        "www.aitherium.io"
      ]
    },
    {
      "id": "liveos",
      "label": "Live OS",
      "href": "https://aitherium.com/os/",
      "hosts": [
        "aitherium.com",
        "www.aitherium.com"
      ],
      "matchPaths": [
        "/os"
      ]
    },
    {
      "id": "docs",
      "label": "Docs",
      "href": "https://docs.aitherium.com/",
      "hosts": [
        "docs.aitherium.com"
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
        "/enterprise",
        "/partners",
        "/discord",
        "/nixmas"
      ]
    },
    {
      "id": "enterprise",
      "label": "Enterprise",
      "href": "https://www.openaw.org/enterprise",
      "hosts": [
        "openaw.org",
        "www.openaw.org",
        "openaw-preview.aitherium.com"
      ],
      "matchPaths": [
        "/enterprise",
        "/self-host"
      ]
    },
    {
      "id": "opencopilot",
      "label": "OpenCopilot",
      "href": "https://opencopilot.dev/",
      "hosts": [
        "opencopilot.dev",
        "www.opencopilot.dev"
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
      "id": "secbench",
      "label": "SecBench",
      "href": "https://agentvs.ai/secbench",
      "hosts": [
        "agentvs.ai",
        "www.agentvs.ai",
        "live.agentvs.ai"
      ]
    },
    {
      "id": "shadowbroker",
      "label": "ShadowBroker",
      "href": "https://aithernet.aitherium.com/",
      "hosts": [
        "aithernet.aitherium.com"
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
    "href": "https://aionyn.com/",
    "hosts": [
      "aionyn.com",
      "aionyn.aitherium.com"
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

  function shouldSuppress() {
    try {
      if (window.top && window.top !== window) return true;
    } catch (_) {
      return true;
    }
    var docEl = document.documentElement;
    if (docEl && docEl.hasAttribute) {
      if (docEl.hasAttribute("data-host") || docEl.hasAttribute("data-app-shell")) return true;
    }
    try {
      var ua = (window.navigator && window.navigator.userAgent)
        ? String(window.navigator.userAgent)
        : ((typeof navigator !== "undefined" && navigator.userAgent) ? String(navigator.userAgent) : "");
      if (/AitherAndroid|AitherAppShell|AitherOS\/Mobile/i.test(ua)) return true;
    } catch (_) {}
    try {
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    } catch (_) {}
    try {
      if (document.querySelector && (document.querySelector("[data-os-phone-home]") || document.querySelector("[data-aither-os]"))) {
        return true;
      }
    } catch (_) {}
    var host = normHost(window.location ? window.location.hostname : "");
    if (host === "openaw.org" || host === "openaw-preview.aitherium.com") {
      return true;
    }
    var path = String(window.location ? window.location.pathname : "/").toLowerCase();
    if (path === "/os" || path.indexOf("/os/") === 0 || path === "/decide" || path.indexOf("/decide/") === 0) {
      return true;
    }
    if (host === "app.aitherium.com" && typeof window.innerWidth === "number" && window.innerWidth < 900) {
      return true;
    }
    return false;
  }

  function unmount() {
    var existing = document.getElementById(HOST_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
    try {
      if (document.documentElement && document.documentElement.style) {
        document.documentElement.style.setProperty("--aither-cbar-h", "0px");
      }
    } catch (_) {}
  }

  function mount() {
    if (shouldSuppress()) {
      unmount();
      return;
    }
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

  function reconcile() {
    if (shouldSuppress()) {
      unmount();
    } else {
      mount();
    }
  }

  function installWatchers() {
    try {
      if (window.history && typeof window.history.pushState === "function" && !window.__aitherCbarHistPatched) {
        window.__aitherCbarHistPatched = true;
        var origPush = window.history.pushState;
        window.history.pushState = function () {
          var r = origPush.apply(this, arguments);
          reconcile();
          return r;
        };
        var origReplace = window.history.replaceState;
        if (typeof origReplace === "function") {
          window.history.replaceState = function () {
            var r = origReplace.apply(this, arguments);
            reconcile();
            return r;
          };
        }
      }
    } catch (_) {}
    try {
      if (window.addEventListener) {
        window.addEventListener("popstate", reconcile);
        window.addEventListener("resize", reconcile);
      }
    } catch (_) {}
    try {
      if (typeof MutationObserver === "function" && document.documentElement) {
        var obs = new MutationObserver(reconcile);
        obs.observe(document.documentElement, { attributes: true, subtree: true, childList: true });
      }
    } catch (_) {}
  }

  function boot() {
    reconcile();
    installWatchers();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
