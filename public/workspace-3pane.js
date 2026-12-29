/* openAW 3-Pane Workspace Shell (Chat + Tabbed Right awcopilot Workspace Pane)
 * Strict CSP compliant: zero inline event handlers, pure openaw-themes.css variables.
 * Exposes window.OpenAW3Pane = { mount(container, ctx), openTab(tabId), setWorkspace(slug) }
 */
(function () {
  "use strict";

  var STYLE_ID = "oaw-3pane-style";
  var GUEST_KEY = "openaw.guest_asks";
  var GUEST_LIMIT = 5;

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = [
      ".oaw3-root{display:grid;grid-template-columns:minmax(0,1fr);height:100%;min-height:calc(100dvh - var(--aither-cbar-h,0px));background:var(--paper);color:var(--ink);position:relative;overflow:hidden}",
      "body.oaw3-dock-dragging iframe{pointer-events:none}",
      ".oaw3-resizer{position:absolute;left:0;top:0;bottom:0;width:10px;cursor:col-resize;z-index:50;background:transparent}",
      ".oaw3-resizer::after{content:'';position:absolute;left:0;top:0;bottom:0;width:2px;background:transparent;transition:background .12s}",
      ".oaw3-resizer:hover::after,body.oaw3-dock-dragging .oaw3-resizer::after{background:var(--accent)}",
      ".oaw3-resizer:hover,body.oaw3-dock-dragging .oaw3-resizer{background:color-mix(in srgb,var(--accent) 18%,transparent)}",
      ".oaw3-msgr-bar{flex:none;height:40px;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 12px;border:0;border-top:1px solid var(--line);background:var(--glass-bg,var(--surface-2));color:var(--ink);font:650 12.5px/1 var(--font,sans-serif);cursor:pointer;width:100%;text-align:left}",
      ".oaw3-msgr-bar:hover{background:color-mix(in srgb,var(--accent) 10%,var(--surface-2));border-top-color:var(--accent)}",
      ".oaw3-msgr-bar.on{background:color-mix(in srgb,var(--accent) 14%,var(--sheet));border-top-color:var(--accent);color:var(--accent)}",
      ".oaw3-msgr-bar-l{display:inline-flex;align-items:center;gap:8px;min-width:0}",
      ".oaw3-msgr-dot{width:8px;height:8px;border-radius:50%;background:#34D399;flex:none}",
      ".oaw3-msgr-bar-r{display:inline-flex;align-items:center;gap:8px;color:var(--muted);font-size:11.5px;font-weight:600}",
      ".oaw3-stream-cur{display:inline-block;width:7px;height:14px;background:var(--accent);margin-left:2px;vertical-align:-2px;animation:oaw3blink .9s steps(1) infinite}",
      "@keyframes oaw3blink{50%{opacity:0}}",
      ".oaw3-stop{border:1px solid var(--line-strong,var(--line));border-radius:10px;background:var(--surface-2);color:var(--ink);font-weight:700;font-size:13px;padding:0 12px;height:36px;cursor:pointer;white-space:nowrap;flex-shrink:0}",
      ".oaw3-stop:hover{border-color:var(--danger,#f87171);color:var(--danger,#f87171)}",
      ".oaw3-suite-bar{display:flex;align-items:center;gap:6px;padding:6px 14px;border-bottom:1px solid var(--line);background:var(--sheet);overflow-x:auto;scrollbar-width:none;flex:none}",
      ".oaw3-suite-bar::-webkit-scrollbar{display:none}",
      ".oaw3-suite-lbl{font:700 10px/1 var(--mono,monospace);text-transform:uppercase;letter-spacing:.12em;color:var(--muted);flex:none;margin-right:2px}",
      ".oaw3-suite-chip{border:1px solid var(--line);background:var(--surface-2);color:var(--ink);border-radius:7px;padding:4px 9px;font-size:11.5px;font-weight:600;cursor:pointer;white-space:nowrap;flex:none}",
      ".oaw3-suite-chip:hover,.oaw3-suite-chip.on{border-color:var(--accent);color:var(--accent)}",
      ".oaw3-suite-card{border:1px solid var(--line);background:var(--sheet);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}",
      ".oaw3-suite-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);font-size:12.5px}",
      ".oaw3-suite-row>div{min-width:0;flex:1}",
      ".oaw3-suite-row b{display:block;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-suite-row span{display:block;color:var(--muted);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-chat-embed-host{flex:1;min-height:0;display:none;flex-direction:column;background:var(--paper)}",
      ".oaw3-chat-embed-host.on{display:flex}",
      ".oaw3-chat-embed-host iframe{width:100%;flex:1;min-height:0;border:0;background:var(--paper)}",
      "body.oaw3-copilot-visible .oaw-dock-wrap,html.oaw-embed-msgr .oaw-dock-wrap,body.oaw3-dock-on:not(.oaw3-dock-closed):not(.oaw3-dock-hidden) .oaw-dock-wrap{display:none !important}",
      "body.oaw3-dock-on.oaw3-dock-closed .oaw-dock-wrap{right:18px !important;bottom:0 !important;z-index:55 !important}",
      "@media(max-width:900px){body.oaw3-dock-on.oaw3-dock-closed .oaw-dock-wrap{bottom:calc(var(--tabbar,58px) + 8px) !important}}",
      "body.oaw3-dock-on.oaw3-dock-closed:not(.oaw3-dock-hidden):not(.oaw3-active) .oaw3-reopen{display:inline-flex}",
      "body.oaw3-dock-on #members:not(.open){display:none !important}",
      "body.oaw3-dock-on .app{grid-template-columns:auto minmax(0,1fr) var(--oaw3-rw,460px) !important}",
      "body.oaw3-dock-on.oaw3-dock-closed .app{grid-template-columns:auto minmax(0,1fr) !important}",
      "body.oaw3-dock-on.oaw3-dock-closed .oaw3-gdock{display:none !important}",
      "body.oaw3-dock-on.oaw3-dock-wide .app{grid-template-columns:auto 0px minmax(0,1fr) !important}",
      "body.oaw3-dock-on.oaw3-dock-wide #main{overflow:hidden !important;visibility:hidden !important;pointer-events:none !important}",
      ".oaw3-gdock{position:relative;height:100%;min-height:0;border-left:1px solid var(--line);background:var(--sheet);display:flex;flex-direction:column;min-width:0;overflow:hidden;z-index:25}",
      "html.oaw-embed-msgr .oaw3-gdock,html.oaw-embed-msgr .oaw3-reopen,body.oaw3-dock-hidden .oaw3-gdock,body.oaw3-dock-hidden .oaw3-reopen{display:none !important}",
      ".oaw3-reopen{position:fixed;right:12px;top:58px;z-index:50;display:none;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;border:1px solid var(--line-strong,var(--line));background:color-mix(in srgb,var(--sheet) 94%,transparent);backdrop-filter:blur(10px);color:var(--ink);font:650 12px/1 var(--font,sans-serif);cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.38)}",
      ".oaw3-reopen:hover{border-color:var(--accent);color:var(--accent)}",
      "@media(max-width:900px){.oaw3-reopen{top:auto;bottom:calc(var(--tabbar,58px) + 66px);right:10px;padding:6px 10px;font-size:11.5px}}",
      ".oaw3-mid.is-empty .oaw3-stage{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;overflow:auto;padding:24px 16px}",
      ".oaw3-mid.is-empty .oaw3-flow{flex:0 0 auto;width:100%;overflow:visible;padding:0 4px 14px}",
      ".oaw3-mid.is-empty .oaw3-hello{min-height:0;padding:0 8px 2px;gap:10px}",
      ".oaw3-mid.is-empty .oaw3-ask{width:100%;max-width:740px;border-top:0;background:transparent;padding:4px 4px 10px}",
      ".oaw3-mid:not(.is-empty) .oaw3-stage{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}",
      ".oaw3-empty-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;max-width:680px;margin:12px auto 0}",
      ".oaw3-empty-sub{margin:10px 0 0;font-size:12.5px;color:var(--muted);text-align:center}",
      ".oaw3-hist-drawer{position:absolute;left:0;top:48px;bottom:0;width:min(280px,86vw);background:var(--sheet);border-right:1px solid var(--line);z-index:35;display:flex;flex-direction:column;box-shadow:12px 0 36px rgba(0,0,0,.45)}",
      ".oaw3-hist-drawer[hidden]{display:none}",
      ".oaw3-hist-hd{padding:10px 12px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:6px}",
      ".oaw3-hist-hd input{flex:1;min-width:0;border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:8px;padding:5px 8px;font-size:12px}",
      ".oaw3-hist-list{flex:1;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:4px}",
      ".oaw3-hist-row{display:flex;align-items:center;gap:4px;border:1px solid transparent;border-radius:8px;padding:6px 8px;cursor:pointer;background:transparent;color:var(--ink);font-size:12.5px;text-align:left}",
      ".oaw3-hist-row:hover,.oaw3-hist-row.on{background:var(--surface-2);border-color:var(--line)}",
      ".oaw3-hist-row.on{border-color:var(--accent)}",
      ".oaw3-hist-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-hist-act{border:0;background:transparent;color:var(--muted);padding:2px 4px;border-radius:4px;cursor:pointer;font-size:11px;flex:none}",
      ".oaw3-hist-act:hover{color:var(--accent);background:var(--paper)}",
      ".oaw3-starter-step{display:flex;align-items:flex-start;gap:12px;border:1px solid var(--line);background:var(--surface-2);padding:12px 14px;border-radius:11px;text-align:left;width:100%;color:var(--ink);cursor:pointer;transition:border-color .12s}",
      ".oaw3-starter-step:hover{border-color:var(--accent)}",
      ".oaw3-starter-num{width:24px;height:24px;border-radius:50%;background:var(--accent-soft,rgba(56,189,248,.14));color:var(--accent);font:700 12px/24px var(--mono,monospace);text-align:center;flex:none}",
      ".oaw3-conn-grid{display:grid;grid-template-columns:1fr;gap:8px}",
      ".oaw3-conn-card{display:flex;align-items:center;gap:10px;border:1px solid var(--line);background:var(--surface-2);border-radius:10px;padding:10px 12px}",
      ".oaw3-conn-card>div{flex:1;min-width:0}",
      ".oaw3-conn-card b{display:block;font-size:13px;color:var(--ink)}",
      ".oaw3-conn-card span{display:block;font-size:11.5px;color:var(--muted);line-height:1.35}",
      "body.oaw3-dock-on #aither-theme-btn,body.oaw3-dock-on .aither-theme-fab{right:calc(var(--oaw3-rw,460px) + 14px) !important}",
      "body.oaw3-dock-on.oaw3-dock-closed #aither-theme-btn,body.oaw3-dock-on.oaw3-dock-closed .aither-theme-fab{right:14px !important}",
      "@media(max-width:1080px){body.oaw3-dock-on #aither-theme-btn,body.oaw3-dock-on .aither-theme-fab{right:14px !important;bottom:calc(var(--tabbar,58px) + 16px) !important}}",
      ".oaw3-gask{position:fixed;left:244px;right:16px;bottom:10px;z-index:45;display:none;justify-content:center;pointer-events:none}",
      ".oaw3-gask.on{display:flex}",
      ".oaw3-gask-in{pointer-events:auto;width:min(740px,100%);display:flex;align-items:center;gap:8px;border:1.5px solid var(--line-strong,var(--line));background:color-mix(in srgb,var(--sheet) 94%,transparent);backdrop-filter:blur(12px);border-radius:16px;padding:6px 8px 6px 12px;box-shadow:0 12px 36px rgba(0,0,0,.45)}",
      ".oaw3-gask-in:focus-within{border-color:var(--accent)}",
      ".oaw3-gask-in input{flex:1;min-width:0;border:0;background:transparent;color:var(--ink);font-size:14px;height:36px;outline:0}",
      ".oaw3-gask-in input::placeholder{color:var(--muted)}",
      "body.oaw3-gask-on #main{padding-bottom:74px !important}",
      "@media(max-width:1080px){body.oaw3-dock-on .app,body.oaw3-dock-on.oaw3-dock-wide .app{grid-template-columns:auto minmax(0,1fr) !important}body.oaw3-dock-on.oaw3-dock-wide #main{visibility:visible !important;pointer-events:auto !important}.oaw3-gdock{position:fixed;inset:0 0 0 auto;width:min(var(--oaw3-rw,460px),100vw);z-index:60;box-shadow:-16px 0 48px rgba(0,0,0,.55)}body.oaw3-dock-wide .oaw3-gdock{width:100vw !important;left:0 !important}}",
      "@media(max-width:900px){.oaw3-gask{left:12px !important;right:12px !important;bottom:calc(var(--tabbar,58px) + 10px)}body.oaw3-dock-on .app{grid-template-columns:minmax(0,1fr) !important}.oaw3-ask{padding:8px 12px calc(var(--tabbar,58px) + 14px) !important}.oaw3-gdock{bottom:var(--tabbar,58px)}#aither-theme-btn,.aither-theme-fab{bottom:calc(var(--tabbar,58px) + 12px) !important}}",
      ".oaw3-mid{display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--paper)}",
      ".oaw3-bar{height:48px;display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid var(--line);background:var(--sheet);flex:none;min-width:0}",
      ".oaw3-ws-title{font-weight:700;font-size:13.5px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:64px;flex-shrink:0}",
      ".oaw3-ws-tag{font-family:var(--mono,monospace);font-size:11px;color:var(--muted);padding:2px 7px;border-radius:6px;border:1px solid var(--line);background:var(--surface-2);white-space:nowrap;flex-shrink:0}",
      ".oaw3-ib{border:1px solid transparent;background:transparent;color:var(--muted);height:32px;padding:0 9px;border-radius:8px;display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0}",
      ".oaw3-ib:hover{background:var(--surface-2);color:var(--ink);border-color:var(--line)}",
      ".oaw3-flow{flex:1;overflow:auto;padding:22px 20px}",
      ".oaw3-col{max-width:740px;margin:0 auto;display:flex;flex-direction:column;gap:14px}",
      ".oaw3-hello{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:20px 8px}",
      ".oaw3-hello h1{margin:0;font-size:clamp(24px,3.2vw,34px);font-weight:750;letter-spacing:-.02em;color:var(--ink)}",
      ".oaw3-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;max-width:620px}",
      ".oaw3-chip{border:1px solid var(--line);background:var(--sheet);color:var(--ink);border-radius:999px;padding:8px 14px;font-size:13px;font-weight:550;cursor:pointer;transition:border-color .12s,background .12s}",
      ".oaw3-chip:hover{border-color:var(--accent);background:var(--surface-2)}",
      ".oaw3-me{align-self:flex-end;max-width:82%;background:var(--surface-2);border:1px solid var(--line);border-radius:14px;padding:9px 14px;font-size:14px;color:var(--ink)}",
      ".oaw3-bot{display:flex;flex-direction:column;gap:10px;max-width:92%}",
      ".oaw3-ans{background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:14px 16px;font-size:14px;line-height:1.62;color:var(--ink)}",
      ".oaw3-code{margin:10px 0;background:var(--code-bg,var(--paper));border:1px solid var(--line);border-radius:10px;overflow:auto}",
      ".oaw3-code-hd{padding:5px 11px;font-size:11px;font-family:var(--mono,monospace);color:var(--muted);border-bottom:1px solid var(--line);text-transform:uppercase;letter-spacing:.05em}",
      ".oaw3-code code{display:block;padding:11px 13px;font-family:var(--mono,monospace);font-size:12.5px;line-height:1.5;color:var(--ink);white-space:pre}",
      ".oaw3-ic{padding:1px 5px;border-radius:5px;background:var(--surface-2);font-family:var(--mono,monospace);font-size:12.5px}",
      ".oaw3-atrace-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:9px;margin-bottom:10px;border-bottom:1px solid var(--line);font-size:12px;font-weight:700;color:var(--accent)}",
      ".oaw3-atrace-chain{font-family:var(--mono,monospace);font-size:11.5px;color:var(--muted)}",
      ".oaw3-astep{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:9px;background:var(--surface-2)}",
      ".oaw3-astep-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:12px}",
      ".oaw3-astep-st{font-size:10.5px;padding:2px 7px;border-radius:999px;background:var(--accent-soft);color:var(--accent);font-family:var(--mono,monospace)}",
      ".oaw3-ans p{margin:0 0 10px}",
      ".oaw3-ans p:last-child{margin-bottom:0}",
      ".oaw3-ans-meta{font-size:11.5px;color:var(--muted);margin-top:10px;display:flex;flex-wrap:wrap;gap:8px}",
      ".oaw3-srcs{display:flex;flex-direction:column;gap:6px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}",
      ".oaw3-srcs-hd{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:2px}",
      ".oaw3-src{display:flex;flex-direction:column;gap:2px;padding:7px 10px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);text-decoration:none;color:var(--ink)}",
      ".oaw3-src:hover{border-color:var(--accent)}",
      ".oaw3-src b{font-size:12.5px;color:var(--ink)}",
      ".oaw3-src span{font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-act{border:1px solid var(--accent);border-radius:12px;background:var(--sheet);padding:12px 14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}",
      ".oaw3-act-warn{border-color:var(--gold,var(--accent))}",
      ".oaw3-act-body{flex:1;min-width:170px}",
      ".oaw3-act-body b{display:block;font-size:13.5px;color:var(--ink);margin-bottom:2px}",
      ".oaw3-act-body span{font-size:12px;color:var(--muted);line-height:1.45;display:block}",
      ".oaw3-ask{padding:10px 18px 14px;border-top:1px solid var(--line);background:var(--paper);flex:none}",
      ".oaw3-box{max-width:740px;margin:0 auto;display:flex;align-items:center;gap:8px;border:1.5px solid var(--line-strong,var(--line));background:var(--sheet);border-radius:16px;padding:6px 8px 6px 14px}",
      ".oaw3-box:focus-within{border-color:var(--accent)}",
      ".oaw3-box textarea,.oaw3-box input{flex:1;min-width:0;border:0;background:transparent;color:var(--ink);font:14.5px/1.45 var(--font,system-ui,sans-serif);min-height:38px;max-height:180px;resize:none;padding:8px 0;outline:0}",
      ".oaw3-box textarea::placeholder,.oaw3-box input::placeholder{color:var(--muted)}",
      ".oaw3-att-btn{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:8px;height:32px;padding:0 9px;font-size:12px;font-weight:600;cursor:pointer;flex:none}",
      ".oaw3-att-btn:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-att-bar{max-width:740px;margin:0 auto 6px;display:flex;gap:6px;flex-wrap:wrap}",
      ".oaw3-att-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;border:1px solid var(--line);background:var(--surface-2);font-size:11.5px;color:var(--ink)}",
      ".oaw3-att-pill button{border:0;background:transparent;color:var(--muted);cursor:pointer;padding:0 2px;font-size:12px}",
      ".oaw3-think{margin:0 0 10px;border:1px solid var(--line);border-radius:9px;background:var(--paper);padding:7px 10px;font-size:12.5px;color:var(--muted)}",
      ".oaw3-think summary{cursor:pointer;font-weight:650;color:var(--muted);user-select:none}",
      ".oaw3-think[open] summary{margin-bottom:6px;color:var(--ink)}",
      ".oaw3-code-hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:11px;color:var(--muted)}",
      ".oaw3-code-cp{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:6px;padding:2px 7px;font-size:10.5px;cursor:pointer}",
      ".oaw3-code-cp:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-ic{font-family:var(--mono,monospace);font-size:12.5px;background:var(--surface-2);border:1px solid var(--line);border-radius:4px;padding:1px 5px}",
      ".oaw3-h3{margin:14px 0 6px;font-size:13.5px;font-weight:750;letter-spacing:.02em;color:var(--ink);border-bottom:1px solid var(--accent-line,var(--line));padding-bottom:4px}",
      ".oaw3-h3:first-child{margin-top:0}",
      ".oaw3-ul{margin:6px 0 10px;padding-left:18px;display:flex;flex-direction:column;gap:5px}",
      ".oaw3-ul li{margin:0;line-height:1.55}",
      ".oaw3-cit{display:inline-block;font-family:var(--mono,monospace);font-size:10.5px;font-weight:700;color:var(--accent);background:var(--accent-soft);border:1px solid var(--accent-line,var(--line));border-radius:4px;padding:0 4px;margin:0 1px;vertical-align:baseline}",
      "@keyframes oaw3Pulse{0%,100%{opacity:1;box-shadow:0 0 0 0 var(--accent-line)}50%{opacity:.55;box-shadow:0 0 0 5px transparent}}",
      ".oaw3-hood{margin:0 0 12px;background:var(--paper);border:1px solid var(--line-strong,var(--line));border-radius:10px;overflow:hidden;font-family:var(--font)}",
      ".oaw3-hood>summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;background:var(--surface,var(--sheet));font-size:11.5px;color:var(--ink);user-select:none}",
      ".oaw3-hood>summary::-webkit-details-marker{display:none}",
      ".oaw3-hood-hl{display:flex;align-items:center;gap:7px;min-width:0;overflow:hidden}",
      ".oaw3-hood-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--accent)}",
      ".oaw3-hood-dot.live{background:var(--accent);animation:oaw3Pulse 1.3s ease-in-out infinite}",
      ".oaw3-hood-dot.done{background:var(--ok,#34D399)}",
      ".oaw3-hood-dot.err{background:var(--gold,#E6B84C)}",
      ".oaw3-hood-tag{font-family:var(--mono,monospace);font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);white-space:nowrap}",
      ".oaw3-hood-why{color:var(--muted);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw3-hood-ms{font-family:var(--mono,monospace);font-size:11px;color:var(--muted);white-space:nowrap;flex:none}",
      ".oaw3-hood-body{padding:10px 11px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px}",
      ".oaw3-hood-reasons{font-size:11.5px;color:var(--ink-2,var(--muted));display:flex;flex-direction:column;gap:3px}",
      ".oaw3-hood-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:7px}",
      ".oaw3-lane{background:var(--surface,var(--sheet));border:1px solid var(--line);border-radius:8px;padding:7px 9px;display:flex;flex-direction:column;gap:3px;min-width:0}",
      ".oaw3-lane.done{border-color:var(--emerald-line,var(--ok))}",
      ".oaw3-lane.running{border-color:var(--accent-line,var(--accent))}",
      ".oaw3-lane.error{border-color:var(--gold-line,var(--gold))}",
      ".oaw3-lane-top{display:flex;align-items:center;justify-content:space-between;gap:6px;font-family:var(--mono,monospace);font-size:10.5px}",
      ".oaw3-lane-name{display:inline-flex;align-items:center;gap:5px;font-weight:700;color:var(--ink);text-transform:uppercase;letter-spacing:.04em}",
      ".oaw3-lane-ms{color:var(--muted);font-size:10px}",
      ".oaw3-lane-sum{font-size:11px;color:var(--muted);line-height:1.35;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}",
      ".oaw3-lane-inf{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 9px;border-radius:7px;background:var(--surface,var(--sheet));border:1px solid var(--accent-line,var(--line));font-family:var(--mono,monospace);font-size:10.5px;color:var(--ink-2,var(--muted))}",
      ".oaw3-lane-inf b{color:var(--accent)}",
      ".oaw3-prov{display:inline-block;font-family:var(--mono,monospace);font-size:9.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:1px 6px;border-radius:4px;margin-right:6px;border:1px solid var(--accent-line,var(--line));background:var(--accent-soft);color:var(--accent)}",
      ".oaw3-prov.microsec{border-color:var(--gold-line);background:var(--gold-soft);color:var(--gold)}",
      ".oaw3-prov.shadowbroker{border-color:var(--emerald-line);background:var(--ok-soft);color:var(--ok)}",
      ".oaw3-prov.neurons{border-color:var(--violet-line);background:var(--violet-soft);color:var(--violet)}",
      ".oaw3-msg-acts{display:flex;align-items:center;gap:6px;margin-top:8px;padding-top:6px;border-top:1px solid var(--line);flex-wrap:wrap}",
      ".oaw3-msg-act{border:1px solid transparent;background:transparent;color:var(--muted);border-radius:6px;padding:3px 8px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".oaw3-msg-act:hover{border-color:var(--line);background:var(--surface-2);color:var(--ink)}",
      ".oaw3-go{border:0;border-radius:10px;background:var(--accent);color:var(--accent-ink,#05090D);font-weight:700;font-size:13px;padding:0 14px;height:36px;cursor:pointer;white-space:nowrap;flex-shrink:0}",
      ".oaw3-foot{max-width:740px;margin:8px auto 0;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--muted);position:relative}",
      ".oaw3-opt-wrap{position:relative;display:inline-flex;align-items:center;gap:8px}",
      ".oaw3-opt-pop{position:absolute;right:0;bottom:calc(100% + 8px);z-index:35;min-width:270px;background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:12px;padding:12px;box-shadow:0 14px 36px rgba(0,0,0,.48);display:flex;flex-direction:column;gap:10px;font-size:12px;color:var(--ink)}",
      ".oaw3-opt-pop[hidden]{display:none}",
      ".oaw3-opt-row{display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".oaw3-opt-row label{color:var(--muted);font-weight:600;white-space:nowrap}",
      ".oaw3-opt-row select{flex:1;min-width:0}",
      ".oaw3-opt-pills{display:flex;gap:6px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--line)}",
      ".oaw3-modes{display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
      ".oaw3-mode{border:1px solid var(--line);background:var(--sheet);color:var(--muted);border-radius:999px;padding:4px 11px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}",
      ".oaw3-mode.on{background:var(--accent);border-color:var(--accent);color:var(--accent-ink,#05090D)}",
      ".oaw3-depth{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:999px;padding:3px 9px;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap}",
      ".oaw3-depth.on{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}",
      ".oaw3-sel{background:var(--sheet);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:3px 8px;font-size:12px}",
      ".oaw3-right{position:relative;border-left:1px solid var(--line);background:var(--sheet);display:flex;flex-direction:column;min-width:0;min-height:0}",
      ".oaw3-tabs{height:48px;display:flex;align-items:center;gap:4px;padding:0 8px;border-bottom:1px solid var(--line);background:var(--sheet);flex:none}",
      ".oaw3-tl-wrap{position:relative;flex:1;min-width:0;display:flex;align-items:center;overflow:hidden}",
      ".oaw3-tl{display:flex;gap:4px;overflow-x:auto;overflow-y:hidden;flex:1;min-width:0;scrollbar-width:none;scroll-behavior:smooth}",
      ".oaw3-tl::-webkit-scrollbar{display:none}",
      ".oaw3-tl-wrap.has-more-left::before,.oaw3-tl-wrap.has-more-right::after{content:'';position:absolute;top:0;bottom:0;width:24px;pointer-events:none;z-index:2}",
      ".oaw3-tl-wrap.has-more-left::before{left:0;background:linear-gradient(to right,var(--sheet),transparent)}",
      ".oaw3-tl-wrap.has-more-right::after{right:0;background:linear-gradient(to left,var(--sheet),transparent)}",
      ".oaw3-tl-more{border:1px solid var(--line);background:var(--surface-2);color:var(--ink);border-radius:7px;height:26px;padding:0 7px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;gap:2px}",
      ".oaw3-tl-more:hover{border-color:var(--accent);color:var(--accent)}",
      ".oaw3-tl-more[hidden]{display:none}",
      ".oaw3-acct{position:relative;display:inline-flex;align-items:center}",
      ".oaw3-acct-btn{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);color:var(--ink);font:600 12.5px/1.2 var(--font);cursor:pointer;max-width:170px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw3-acct-btn:hover{border-color:var(--accent);color:var(--accent)}",
      ".oaw3-acct-av{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:var(--accent);color:var(--accent-ink,#07080B);font:700 11px/1 var(--font);flex:none;text-transform:uppercase}",
      ".oaw3-acct-pop{position:absolute;right:0;top:calc(100% + 6px);min-width:205px;background:var(--sheet);border:1px solid var(--line);border-radius:10px;padding:6px;box-shadow:0 12px 32px rgba(0,0,0,.38);z-index:25;display:flex;flex-direction:column;gap:2px}",
      ".oaw3-acct-pop[hidden]{display:none}",
      ".oaw3-acct-pop button{text-align:left;padding:7px 10px;border-radius:7px;border:0;background:transparent;color:var(--ink);font:500 13px/1.25 var(--font);cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".oaw3-acct-pop button:hover{background:var(--surface-2);color:var(--accent)}",
      ".oaw3-acct-pop .oaw3-acct-div{height:1px;background:var(--line);margin:4px 2px}",
      ".oaw3-acct-pop .oaw3-acct-head{padding:6px 10px 4px;font:600 12px/1.3 var(--font);color:var(--muted)}",
      ".oaw3-tab{display:inline-flex;align-items:center;border:1px solid transparent;border-radius:8px;flex:none;background:transparent}",
      ".oaw3-tab.on{background:var(--surface-2);border-color:var(--line)}",
      ".oaw3-tab button{border:0;background:transparent;color:var(--muted);padding:5px 7px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}",
      ".oaw3-tab.on button:first-child{color:var(--ink)}",
      ".oaw3-tab .oaw3-x{padding:6px 7px 6px 2px;font-size:11px;opacity:.7}",
      ".oaw3-tab .oaw3-x:hover{opacity:1;color:var(--danger)}",
      ".oaw3-pane{flex:1;overflow:hidden;padding:0;display:flex;flex-direction:column;min-height:0}",
      ".oaw3-tab-content{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;min-height:0}",
      ".oaw3-tab-content.is-frame{padding:0;overflow:hidden;gap:0}",".oaw3-ws-host{flex:1;min-width:0;min-height:0;overflow:hidden;display:none;flex-direction:column;background:var(--paper)}",".oaw3-ws-host>.oaw-os,.oaw3-ws-host>.oaw-os-shell{height:100% !important;min-height:0 !important;flex:1 !important;border:0 !important;border-radius:0 !important}",
      ".oaw3-msgr-host{flex:1;min-width:0;min-height:0;overflow:hidden;display:none;flex-direction:column;background:var(--paper)}",
      ".oaw3-msgr-host>.oaw-msgr-shell{height:100% !important;min-height:0 !important;flex:1 !important;border:0 !important;border-radius:0 !important}",
      ".oaw3-frame-note{padding:7px 12px;border-bottom:1px solid var(--line);background:var(--surface-2);font-size:11.5px;color:var(--muted);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex:none}",
      ".oaw3-card{background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:13px 14px;display:flex;flex-direction:column;gap:10px}",
      ".oaw3-hd{display:flex;justify-content:space-between;align-items:center;gap:8px}",
      ".oaw3-hd h2,.oaw3-hd b{margin:0;font-size:14px;font-weight:700;color:var(--ink)}",
      ".oaw3-it{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--ink)}",
      ".oaw3-it>div{flex:1;min-width:0}",
      ".oaw3-sq{width:10px;height:10px;border-radius:3px;flex:none;background:var(--accent)}",
      ".oaw3-it input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent);flex:none;cursor:pointer}",
      ".oaw3-link{display:flex;align-items:center;gap:10px;border:1px solid var(--line);background:var(--surface-2);padding:10px 12px;border-radius:10px;text-align:left;width:100%;color:var(--ink);cursor:pointer}",
      ".oaw3-link:hover{border-color:var(--accent)}",
      ".oaw3-link>div{flex:1;min-width:0}",
      ".oaw3-link b{display:block;font-size:13px}",
      ".oaw3-link span{font-size:11.5px;color:var(--muted)}",
      ".oaw3-btn{border:1px solid var(--line);background:var(--sheet);color:var(--ink);border-radius:8px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex-shrink:0}",
      ".oaw3-btn:hover{border-color:var(--accent)}",
      ".oaw3-btn.pri{background:var(--accent);border-color:var(--accent);color:var(--accent-ink,#05090D)}",
      ".oaw3-cta-link{border:0;background:transparent;padding:0;color:var(--accent);font:inherit;font-weight:650;cursor:pointer;text-decoration:underline}",
      ".oaw3-code{display:block;background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:9px 11px;font-family:var(--mono,monospace);font-size:12px;color:var(--ink);overflow:auto;white-space:pre}",
      ".oaw3-menu{position:relative}",
      ".oaw3-pop{position:absolute;right:0;top:36px;z-index:20;background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:10px;padding:5px;min-width:160px;box-shadow:0 12px 32px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:2px}",
      ".oaw3-pop[hidden]{display:none}",
      ".oaw3-pop button{border:0;background:transparent;color:var(--ink);text-align:left;padding:7px 10px;border-radius:7px;font-size:12.5px;font-weight:550;cursor:pointer}",
      ".oaw3-pop button:hover{background:var(--surface-2);color:var(--accent)}",
      ".oaw3-frame{width:100%;flex:1;min-height:500px;border:0;background:var(--paper)}",
      ".oaw3-signup-short{display:none}",
      "@media(max-width:1080px){.oaw3-root{grid-template-columns:minmax(0,1fr)}.oaw3-right{position:fixed;inset:0 0 0 auto;width:min(var(--oaw3-rw,460px),100vw);z-index:60;box-shadow:-16px 0 48px rgba(0,0,0,.55)}body.oaw3-dock-wide .oaw3-right{width:100vw !important;left:0 !important}}",
      "@media(max-width:640px){.oaw3-right{width:100vw;bottom:56px}.oaw3-flow{padding:16px 12px}.oaw3-ask{padding:8px 12px 66px}.oaw3-hide-mob{display:none}}",
      "@media(max-width:640px){.oaw3-bar{padding:0 10px;gap:6px}.oaw3-ws-tag{display:none}.oaw3-ws-title{font-size:14px;min-width:66px;overflow:visible;text-overflow:clip}.oaw3-bar .oaw3-btn{padding:5px 9px;font-size:11.5px;white-space:nowrap}.oaw3-bar .oaw3-ib{padding:0 7px;font-size:11.5px}.oaw3-signup-long{display:none}.oaw3-signup-short{display:inline}.oaw3-show-lbl{display:none}}"
    ].join("\n");
    document.head.appendChild(st);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cleanDisplayText(raw) {
    var s = String(raw == null ? "" : raw);
    s = s
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\((?:https?|mailto):[^)]*\)/gi, "$1")
      .replace(/\[\]\([^)]*\)/g, "")
      .replace(/\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return s;
  }

  function cleanSnippetTextUi(raw) {
    return cleanDisplayText(raw).replace(/^\s*#{1,6}\s+/gm, "").replace(/\s+/g, " ").trim();
  }

  function formatInlineMd(text) {
    return esc(text)
      .replace(/`([^`]+)`/g, '<code class="oaw3-ic">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\[(\d{1,2})\]/g, '<span class="oaw3-cit">[$1]</span>');
  }

  function formatAnswerHtml(raw) {
    var src = String(raw == null ? "" : raw);
    var thinkBlocks = [];
    src = src.replace(/<think>([\s\S]*?)<\/think>/gi, function (_m, inner) {
      var trimmed = String(inner || "").trim();
      if (trimmed) thinkBlocks.push(trimmed);
      return "";
    });
    var openThink = src.search(/<think>/i);
    if (openThink !== -1) {
      var partial = src.slice(openThink + 7).trim();
      if (partial) thinkBlocks.push(partial);
      src = src.slice(0, openThink);
    }
    var cleaned = cleanDisplayText(src);
    var prefixHtml = thinkBlocks.length
      ? '<details class="oaw3-think"><summary>Reasoning (' + thinkBlocks.join(" ").split(/\s+/).length + ' words)</summary><div>' + esc(thinkBlocks.join("\n\n")).replace(/\n/g, "<br>") + '</div></details>'
      : "";
    if (!cleaned) return prefixHtml;
    var segments = [];
    var re = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
    var lastIdx = 0;
    var m;
    while ((m = re.exec(cleaned)) !== null) {
      if (m.index > lastIdx) segments.push({ type: "text", val: cleaned.slice(lastIdx, m.index) });
      segments.push({ type: "code", lang: m[1] || "code", val: m[2].replace(/\n$/, "") });
      lastIdx = m.index + m[0].length;
    }
    if (lastIdx < cleaned.length) segments.push({ type: "text", val: cleaned.slice(lastIdx) });
    return prefixHtml + segments.map(function (seg) {
      if (seg.type === "code") {
        return '<pre class="oaw3-code"><div class="oaw3-code-hd"><span>' + esc(seg.lang) + '</span><button type="button" class="oaw3-code-cp" data-3copycode="1">Copy</button></div><code>' + esc(seg.val) + '</code></pre>';
      }
      var lines = seg.val.split("\n");
      var out = [];
      var paraBuf = [];
      var listBuf = [];
      var flushPara = function () {
        if (!paraBuf.length) return;
        out.push("<p>" + paraBuf.map(formatInlineMd).join("<br>") + "</p>");
        paraBuf = [];
      };
      var flushList = function () {
        if (!listBuf.length) return;
        out.push('<ul class="oaw3-ul">' + listBuf.map(function (item) { return "<li>" + formatInlineMd(item) + "</li>"; }).join("") + "</ul>");
        listBuf = [];
      };
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i].trim();
        if (!ln) { flushPara(); flushList(); continue; }
        var hm = /^#{1,4}\s+(.+)$/.exec(ln);
        if (hm) {
          flushPara(); flushList();
          var hText = hm[1].replace(/^\*\*|\*\*$/g, "").replace(/[^\x20-\x7E\u00A0-\u024F\u2010-\u2027]/g, "").trim();
          out.push('<h3 class="oaw3-h3">' + formatInlineMd(hText) + "</h3>");
          continue;
        }
        var lm = /^[-*•]\s+(.+)$/.exec(ln);
        if (lm) {
          flushPara();
          listBuf.push(lm[1]);
          continue;
        }
        flushList();
        paraBuf.push(ln);
      }
      flushPara(); flushList();
      return out.join("");
    }).join("");
  }

  function formatDomain(u) {
    try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return ""; }
  }

  function isInternalCodePrTask(t) {
    var title = String((t && t.title) || "").trim();
    return /^\[PR\]\s*#\d+/i.test(title) || /^#\d+\s+(feat|fix|chore|refactor|docs|ci|perf|test)\(/i.test(title);
  }

  function formatWorkspaceRole(ctx) {
    if (!ctx || !ctx.signedIn) return "Guest";
    var raw = String(ctx.wsRole || "").trim().toLowerCase();
    if (raw === "owner") return "Owner";
    if (raw === "admin" || raw === "lead" || raw === "maintainer") return raw.charAt(0).toUpperCase() + raw.slice(1);
    if (raw === "member" || raw === "contributor") return "Member";
    return "Viewer";
  }

  var state = {
    container: null,
    ctx: null,
    slug: "openaw",
    wsName: "openAW",
    wsTag: "w/openaw",
    mode: "ask", // ask | research
    depth: "quick", // quick | standard | exa
    compute: (function () { try { return localStorage.getItem("openaw.compute") === "local" ? "local" : "cloud"; } catch (_) { return "cloud"; } })(),
    localNode: null, // verified paired & reachable local PC node, or null
    rightOpen: typeof window !== "undefined" ? window.innerWidth > 1080 : true,
    rightWidth: (function () { try { var n = parseInt(localStorage.getItem("openaw.3pane_rw") || "460", 10); return (n >= 340 && n <= 1200) ? n : 460; } catch (_) { return 460; } })(),
    wide: false,
    menuOpen: false,
    acctMenuOpen: false,
    tabs: ["Workspace", "awcopilot", "Messenger"],
    activeTab: "Workspace",
    userPickedTab: false,
    fleetNodes: [],
    copilotSrc: "",
    chat: [],
    loading: false,
    appsCatalog: [],
    installedSlugs: {},
    tasks: [],
    docs: [],
    filePerms: { "Workspace Docs": true, "Project Tasks": true, "Private Notes": false },
    loadedSlug: "",
    loadedAuthKey: "",
    mountedWsSlug: "",
    mountedMsgrKey: "",
    pendingMsgrPeer: "",
    threads: [],
    activeThreadId: "",
    historyOpen: false,
    historySearch: "",
    connectorsCatalog: [],
    installedPlugins: {},
    workspaceMcpServers: [],
    mcpProbingId: "",
    customMcpServers: (function () { try { return JSON.parse(localStorage.getItem("openaw.custom_mcp_v1") || "[]") || []; } catch (_) { return []; } })(),
    connectorsLoaded: false,
    chatModel: (function () { try { return localStorage.getItem("openaw.chat_model") || "aither-auto"; } catch (_) { return "aither-auto"; } })(),
    chatModels: [],
    chatPersona: (function () { try { return localStorage.getItem("openaw.chat_persona") || "aither"; } catch (_) { return "aither"; } })(),
    attachments: [],
    useWeb: true,
    useRag: "auto",
    useSense: false,
    useMicrosec: "auto",
    useShadowbroker: "auto",
    optionsOpen: false,
    liveTrace: null,
    liveTraceTimer: null,
    streamAbort: null,
    prevTabBeforeMsgr: "Workspace",
    suiteBarOpen: false,
    activeSuiteSurface: ""
  };

  var CLIENT_PLACE_RE = /\b(cuba|havana|taiwan|ukraine|kyiv|russia|moscow|china|beijing|iran|tehran|israel|gaza|red sea|hormuz|yemen|venezuela|caracas|north korea|south korea|japan|india|pakistan|syria|lebanon|sudan|panama|nato|black sea|south china sea|persian gulf|caribbean|middle east)\b/i;
  var CLIENT_INTEL_RE = /\b(shadowbroker|aithernet|osint|intel|intelligence|war|warship|navy|naval|airstrike|strike|missile|drone|radar|ads-?b|ais|vessel|satellite|military|conflict|geopolit|sanction|embargo|microsec|threatfeed|stix|ioc|cve-\d{4}-\d+|cve|zero[- ]?day|0day|exploit|vulnerab|malware|ransomware|apt\d*|breach|cyber|ddos|firewall|advisory|espionage|sigint)\b/i;
  var CLIENT_BUILD_RE = /^\s*(?:please\s+)?(?:build|create|make|generate|spin up|deploy)\s+(?:me\s+)?(?:a|an)?\s*(?:live\s+)?(?:interactive\s+)?(?:web\s+)?(?:app|tool|dashboard|tracker|calculator|game|quiz|visualizer|chart|board|planner|kanban|timer|monitor|simulator)\b/i;

  function cycleAutoFlag(cur) {
    if (cur === "auto" || cur === undefined) return "on";
    if (cur === "on" || cur === true) return "off";
    return "auto";
  }

  function flagLabel(name, val) {
    var v = (val === true) ? "on" : (val === false ? "off" : (val || "auto"));
    return name + " · " + (v === "on" ? "On" : v === "off" ? "Off" : "Auto");
  }

  function flagPayload(val) {
    if (val === "on" || val === true) return true;
    if (val === "off" || val === false) return false;
    return "auto";
  }

  function planClientRouting(q, signedIn) {
    var hasAtt = Boolean(state.attachments && state.attachments.length);
    if (state.mode === "build") return { route: "build", reason: "Build App mode -> Workers for Platforms (openaw-apps)" };
    if (state.mode === "agent") return { route: "agent", reason: "Agent mode -> Workspace A2A Digital Twins" };
    if (state.mode === "research") return { route: "research", reason: "Deep Research mode -> multi-source synthesis" };
    if (state.mode === "swarm") return { route: "swarm", autoRouted: false, reason: "Aither Swarm -> AitherSearch + MicroSec STIX + ShadowBroker OSINT + Neurons" };
    if (signedIn && !hasAtt && CLIENT_BUILD_RE.test(q)) {
      return { route: "build", autoRouted: true, reason: "Detected live app build request -> auto-routing to Workers for Platforms App Builder" };
    }
    var forcedSwarm = state.useMicrosec === "on" || state.useShadowbroker === "on";
    var allowAutoSwarm = state.useMicrosec !== "off" || state.useShadowbroker !== "off";
    var pm = CLIENT_PLACE_RE.exec(q);
    var intelHit = CLIENT_INTEL_RE.test(q);
    if (signedIn && !hasAtt && (forcedSwarm || (allowAutoSwarm && (pm || intelHit)))) {
      return {
        route: "swarm",
        autoRouted: !forcedSwarm,
        place: pm ? pm[0] : "",
        reason: pm
          ? ("Auto-detected geo/OSINT query (" + pm[0] + ") -> engaging ShadowBroker + MicroSec STIX + AitherSearch + Neurons")
          : "Auto-detected intel/security query -> engaging MicroSec STIX + ShadowBroker + AitherSearch + Neurons"
      };
    }
    return {
      route: "ask",
      autoRouted: true,
      reason: "World-Model Surprise Cache (L1 Edge PoP -> L2 D1 -> L3 Strata) + AitherSearch + Sovereign GPU"
    };
  }

  function startLiveTrace(title, reason, lanes) {
    stopLiveTrace();
    state.liveTrace = {
      title: title,
      reason: reason,
      startedAt: Date.now(),
      live: true,
      lanes: lanes || []
    };
    state.liveTraceTimer = setInterval(function () {
      var el = document.querySelector("[data-3livems='1']");
      if (el && state.liveTrace) {
        el.textContent = ((Date.now() - state.liveTrace.startedAt) / 1000).toFixed(1) + "s";
      }
    }, 150);
  }

  function stopLiveTrace() {
    if (state.liveTraceTimer) { clearInterval(state.liveTraceTimer); state.liveTraceTimer = null; }
    state.liveTrace = null;
  }

  function providerBadgeHtml(prov) {
    var p = String(prov || "").toLowerCase();
    if (p.indexOf("microsec") !== -1) return '<span class="oaw3-prov microsec">MicroSec STIX</span>';
    if (p.indexOf("shadowbroker") !== -1) return '<span class="oaw3-prov shadowbroker">ShadowBroker</span>';
    if (p.indexOf("neuron") !== -1 || p.indexOf("nexus") !== -1) return '<span class="oaw3-prov neurons">Neurons</span>';
    if (p.indexOf("aithersearch") !== -1) return '<span class="oaw3-prov">AitherSearch</span>';
    return "";
  }

  function renderHoodHtml(hood, isLive) {
    if (!hood) return "";
    var liveFlag = Boolean(isLive || hood.live);
    var elapsedTxt = hood.elapsedMs != null
      ? (hood.elapsedMs >= 1000 ? (hood.elapsedMs / 1000).toFixed(1) + "s" : hood.elapsedMs + " ms")
      : (hood.startedAt ? ((Date.now() - hood.startedAt) / 1000).toFixed(1) + "s" : "");
    var dotCls = liveFlag ? "live" : (hood.error ? "err" : "done");
    var tagTxt = liveFlag ? "LIVE · UNDER THE HOOD" : "UNDER THE HOOD";
    var whyTxt = hood.headline || (Array.isArray(hood.reasons) && hood.reasons[0]) || hood.title || "Sovereign Pipeline";
    var lanesArr = Array.isArray(hood.lanes) ? hood.lanes : [];
    var gridHtml = lanesArr.length
      ? '<div class="oaw3-hood-grid">' + lanesArr.map(function (ln) {
          var st = ln.status || "running";
          var lDot = st === "done" ? "done" : st === "error" ? "err" : "live";
          var msStr = ln.elapsed_ms ? (ln.elapsed_ms + " ms") : (st === "running" ? "running" : "—");
          return '<div class="oaw3-lane ' + esc(st) + '">' +
            '<div class="oaw3-lane-top">' +
              '<span class="oaw3-lane-name"><span class="oaw3-hood-dot ' + lDot + '"></span>' + esc(ln.label || ln.lane) + '</span>' +
              '<span class="oaw3-lane-ms">' + esc(msStr) + '</span>' +
            '</div>' +
            '<div class="oaw3-lane-sum">' + esc(ln.summary || ln.target || "") + '</div>' +
          '</div>';
        }).join("") + '</div>'
      : "";
    var reasonsHtml = (Array.isArray(hood.reasons) && hood.reasons.length)
      ? '<div class="oaw3-hood-reasons">' + hood.reasons.map(function (r) {
          return '<div>· ' + esc(r) + '</div>';
        }).join("") + '</div>'
      : "";
    var infHtml = hood.inference
      ? '<div class="oaw3-lane-inf"><span><b>INFERENCE</b> · ' + esc(hood.inference.tier || "") + (hood.inference.model ? " · " + esc(hood.inference.model) : "") + '</span>' +
          '<span>' + esc(hood.inference.detail || (hood.inference.ttft_ms != null ? ("TTFT " + hood.inference.ttft_ms + " ms") : (liveFlag ? "streaming..." : "complete"))) + '</span></div>'
      : "";
    var openAttr = (liveFlag || hood.defaultOpen) ? " open" : "";
    return '<details class="oaw3-hood"' + openAttr + '>' +
      '<summary>' +
        '<span class="oaw3-hood-hl"><span class="oaw3-hood-dot ' + dotCls + '"></span><span class="oaw3-hood-tag">' + tagTxt + '</span><span class="oaw3-hood-why">' + esc(whyTxt) + '</span></span>' +
        '<span class="oaw3-hood-ms"' + (liveFlag ? ' data-3livems="1"' : '') + '>' + esc(elapsedTxt) + '</span>' +
      '</summary>' +
      '<div class="oaw3-hood-body">' + reasonsHtml + gridHtml + infHtml + '</div>' +
    '</details>';
  }

  var PERSONA_PROMPTS = {
    aither: "You are Aither, the Prime Spirit and local-first assistant in openAW. Answer ANY topic directly — current events, news, science, coding, writing, and workspace operations. Never refuse general questions or claim you are limited to AitherOS software. Be sharp, honest, and concise.",
    lyra: "You are Lyra, deep research and verification specialist. Answer any topic clearly, ground claims in provided sources when present, compare tradeoffs, and flag uncertainty plainly.",
    demiurge: "You are Demiurge, principal systems and software architect. Give clean, production-grade code, architecture, and technical answers on any topic.",
    atlas: "You are Atlas, operations and multi-agent infrastructure planner. Break work into clear concrete execution steps.",
    iris: "You are Iris, visual design and media systems director. Focus on clean typography, layout, and creative clarity.",
    aeon: "You are Aeon, multi-perspective synthesis voice of the Aither collective. Synthesize engineering, research, current events, and operations cleanly."
  };

  async function loadChatModels() {
    if (state.chatModels.length) return;
    try {
      var r = await apiJson("/api/chat/models");
      var list = (r.ok && r.data && (r.data.models || r.data.data)) || [];
      if (Array.isArray(list) && list.length) {
        state.chatModels = list.map(function (m) {
          var id = String((m && (m.id || m.model || m.name)) || "").trim();
          var label = String((m && (m.label || m.display_name || m.name || m.id)) || id).trim();
          return id ? { id: id, label: label } : null;
        }).filter(Boolean);
        draw();
      }
    } catch (_) {}
  }

  function postWorkspaceContextToAitherChat() {}

  function focusSuiteInDock(surface, itemId) {
    var s = String(surface || "").toLowerCase();
    state.userPickedTab = true;
    state.rightOpen = true;
    if (s === "relay") {
      openTab("Messenger");
      return;
    }
    if (s === "artcraft") {
      openTab("Studio");
      return;
    }
    if (s === "strata") {
      openTab("Files");
      return;
    }
    if (s === "aitherone" || s === "nexus" || s === "lockbox") {
      openTab("Workspace");
      var ctx = state.ctx || {};
      if (s === "lockbox" && typeof ctx.onOpenOsApp === "function") {
        ctx.onOpenOsApp("lockbox");
      }
      return;
    }
    openTab("Workspace");
  }

  async function runCore6SuiteAction(surface) {
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      if (typeof ctx.onSignUp === "function") ctx.onSignUp();
      return;
    }
    var actionMap = {
      aitherone: { action: "aitherone.docs", label: "AitherOne Docs", payload: { limit: 6 } },
      strata: { action: "strata.list", label: "AitherStrata Files", payload: { limit: 6 } },
      nexus: { action: "nexus.search", label: "AitherNexus Knowledge", payload: { query: state.wsName || state.slug || "openaw", limit: 5 } },
      lockbox: { action: "lockbox.list", label: "Lockbox (metadata only)", payload: {} },
      relay: { action: "relay.messages", label: "Workspace Relay", payload: { limit: 6 } },
      artcraft: { action: "artcraft.status", label: "ArtCraft / Studio", payload: {} }
    };
    var spec = actionMap[surface];
    if (!spec) return;
    state.activeSuiteSurface = surface;
    state.chat.push({ me: "Core-6 · " + spec.label });
    state.loading = true;
    draw();
    try {
      var r = await apiJson("/api/chat/suite", {
        method: "POST",
        body: JSON.stringify({
          action: spec.action,
          scope: "space:" + (state.slug || "openaw"),
          payload: spec.payload
        })
      });
      state.loading = false;
      if (!r.ok || !r.data) {
        state.chat.push({ text: (r.data && r.data.error && r.data.error.message) || ("Core-6 " + spec.label + " returned HTTP " + r.status + ".") });
        draw();
        return;
      }
      var d = r.data;
      var items = [];
      if (Array.isArray(d.docs)) {
        items = d.docs.map(function (x) { return { id: x.id, title: x.title, meta: x.project || x.updatedAt || "" }; });
      } else if (Array.isArray(d.items)) {
        items = d.items.map(function (x) { return { id: x.id, title: x.name || x.title || x.id, meta: x.kind || "" }; });
      } else if (Array.isArray(d.citations)) {
        items = d.citations.map(function (x) { return { id: x.doc_id || String(x.index || ""), title: x.title || "Nexus hit", meta: x.snippet || "" }; });
      } else if (Array.isArray(d.messages)) {
        items = d.messages.map(function (x) { return { id: x.id, title: "@" + (x.author || "member") + (x.title ? " · " + x.title : ""), meta: x.body || "" }; });
      } else if (d.engines && typeof d.engines === "object") {
        items = Object.keys(d.engines).map(function (k) { return { id: k, title: k, meta: String(d.engines[k]) }; });
      }
      state.chat.push({
        suiteCard: {
          surface: surface,
          label: spec.label,
          source: d.source || "openaw-suite",
          items: items.slice(0, 6),
          studioUrl: d.studio_url || ""
        },
        text: "Queried Core-6 " + spec.label + " (" + items.length + " item" + (items.length === 1 ? "" : "s") + ").",
        meta: "Core-6 Suite · " + spec.action + " · w/" + (state.slug || "openaw")
      });
      draw();
    } catch (_) {
      state.loading = false;
      state.chat.push({ text: "Could not reach Core-6 Suite endpoint." });
      draw();
    }
  }

  var GUEST_THREADS_KEY = "openaw.guest_threads_v1";
  function readGuestThreads() {
    try {
      var arr = JSON.parse(localStorage.getItem(GUEST_THREADS_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function writeGuestThreads(arr) {
    try { localStorage.setItem(GUEST_THREADS_KEY, JSON.stringify((arr || []).slice(0, 30))); } catch (_) {}
  }

  async function loadChatThreads() {
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      state.threads = readGuestThreads();
      return;
    }
    try {
      var scope = "space:" + (state.slug || "openaw");
      var r = await apiJson("/api/os/chat/threads?scope=" + encodeURIComponent(scope));
      if (r.ok && r.data && Array.isArray(r.data.threads)) {
        state.threads = r.data.threads;
      }
    } catch (_) {}
  }

  async function openChatThread(tid) {
    if (!tid) return;
    var ctx = state.ctx || {};
    state.activeThreadId = tid;
    state.historyOpen = false;
    if (!ctx.signedIn) {
      var gt = readGuestThreads().find(function (t) { return t.id === tid; });
      if (gt && Array.isArray(gt.messages)) {
        state.chat = gt.messages.slice();
      }
      draw();
      return;
    }
    try {
      var r = await apiJson("/api/os/chat/threads/" + encodeURIComponent(tid));
      if (r.ok && r.data && Array.isArray(r.data.messages)) {
        state.chat = r.data.messages.map(function (m) {
          if (m.role === "user") return { me: m.content };
          return { text: m.content, meta: m.model || "" };
        });
      }
    } catch (_) {}
    draw();
  }

  async function persistTurnToThread(userText, asstObj) {
    var ctx = state.ctx || {};
    var asstText = String((asstObj && asstObj.text) || "").trim();
    var asstModel = String((asstObj && asstObj.meta) || "").trim();
    if (!userText) return;
    if (!ctx.signedIn) {
      var list = readGuestThreads();
      var tid = state.activeThreadId || ("g_" + Date.now().toString(36));
      state.activeThreadId = tid;
      var existing = list.find(function (t) { return t.id === tid; });
      if (!existing) {
        existing = { id: tid, title: userText.slice(0, 60), updated_at: new Date().toISOString(), messages: [] };
        list.unshift(existing);
      } else {
        existing.updated_at = new Date().toISOString();
      }
      existing.messages = state.chat.slice(-40);
      writeGuestThreads(list);
      state.threads = list;
      return;
    }
    try {
      var scope = "space:" + (state.slug || "openaw");
      if (!state.activeThreadId) {
        var cr = await apiJson("/api/os/chat/threads", {
          method: "POST",
          body: JSON.stringify({ scope: scope, title: userText.slice(0, 60) })
        });
        if (cr.ok && cr.data && cr.data.thread && cr.data.thread.id) {
          state.activeThreadId = cr.data.thread.id;
          state.threads.unshift(cr.data.thread);
        }
      }
      if (state.activeThreadId) {
        await apiJson("/api/os/chat/threads/" + encodeURIComponent(state.activeThreadId) + "/messages", {
          method: "POST",
          body: JSON.stringify({
            content: userText,
            store_only: true,
            assistant_content: asstText,
            model: asstModel
          })
        });
      }
    } catch (_) {}
  }

  async function deleteChatThread(tid) {
    if (!tid) return;
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      var next = readGuestThreads().filter(function (t) { return t.id !== tid; });
      writeGuestThreads(next);
      state.threads = next;
    } else {
      await apiJson("/api/os/chat/threads/" + encodeURIComponent(tid), { method: "DELETE" });
      state.threads = state.threads.filter(function (t) { return t.id !== tid; });
    }
    if (state.activeThreadId === tid) {
      state.activeThreadId = "";
      state.chat = [];
    }
    draw();
  }

  async function renameChatThread(tid) {
    var cur = state.threads.find(function (t) { return t.id === tid; });
    var nextTitle = window.prompt("Rename conversation:", (cur && cur.title) || "");
    if (!nextTitle || !nextTitle.trim()) return;
    nextTitle = nextTitle.trim().slice(0, 80);
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      var list = readGuestThreads();
      list.forEach(function (t) { if (t.id === tid) t.title = nextTitle; });
      writeGuestThreads(list);
      state.threads = list;
    } else {
      await apiJson("/api/os/chat/threads/" + encodeURIComponent(tid), {
        method: "PATCH",
        body: JSON.stringify({ title: nextTitle })
      });
      state.threads.forEach(function (t) { if (t.id === tid) t.title = nextTitle; });
    }
    draw();
  }

  async function loadConnectorsData() {
    var ctx = state.ctx || {};
    var slug = encodeURIComponent(state.slug || "openaw");
    var reqs = [apiJson("/api/plugins")];
    if (ctx.signedIn) {
      reqs.push(apiJson("/api/projects/" + slug + "/plugins"));
      reqs.push(apiJson("/api/workspaces/" + slug + "/control-plane"));
    }
    var res = await Promise.allSettled(reqs);
    if (res[0].status === "fulfilled" && res[0].value.ok && res[0].value.data) {
      var d = res[0].value.data;
      state.connectorsCatalog = Array.isArray(d.plugins) ? d.plugins : (Array.isArray(d.connectors) ? d.connectors : []);
    }
    var pMap = {};
    if (res[1] && res[1].status === "fulfilled" && res[1].value.ok && res[1].value.data) {
      var inst = res[1].value.data.plugins || res[1].value.data.installed || [];
      inst.forEach(function (p) {
        var pid = String(p.plugin_id || p.id || p.slug || "").toLowerCase();
        if (pid) pMap[pid] = true;
      });
    }
    if (res[2] && res[2].status === "fulfilled" && res[2].value.ok && res[2].value.data) {
      var mcps = res[2].value.data.mcp_servers || [];
      if (Array.isArray(mcps)) state.workspaceMcpServers = mcps;
    }
    state.installedPlugins = pMap;
    state.connectorsLoaded = true;
    drawDock();
  }

  async function probeWorkspaceMcp(srvId) {
    if (!srvId) return;
    state.mcpProbingId = srvId;
    drawDock();
    try {
      var slug = encodeURIComponent(state.slug || "openaw");
      var pr = await apiJson("/api/workspaces/" + slug + "/mcp-servers/" + encodeURIComponent(srvId) + "/probe", { method: "POST" });
      if (pr.ok && pr.data && pr.data.probe) {
        var pb = pr.data.probe;
        state.workspaceMcpServers = (state.workspaceMcpServers || []).map(function (s) {
          if (s.id !== srvId) return s;
          return Object.assign({}, s, {
            last_probe_ok: pb.reachable ? 1 : 0,
            last_probe_tools: pb.tool_count || 0,
            last_probe_note: pb.note || ""
          });
        });
      }
    } catch (_) {}
    state.mcpProbingId = "";
    drawDock();
  }

  async function toggleConnector(pluginId, pluginName) {
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      if (typeof ctx.onSignUp === "function") ctx.onSignUp();
      return;
    }
    var pid = String(pluginId || "").toLowerCase();
    var isOn = Boolean(state.installedPlugins[pid]);
    if (isOn) {
      await apiJson("/api/projects/" + encodeURIComponent(state.slug) + "/plugins/" + encodeURIComponent(pid), { method: "DELETE" });
      delete state.installedPlugins[pid];
    } else {
      var r = await apiJson("/api/projects/" + encodeURIComponent(state.slug) + "/plugins", {
        method: "POST",
        body: JSON.stringify({ plugin_id: pid, name: pluginName || pid })
      });
      if (r.ok) state.installedPlugins[pid] = true;
    }
    drawDock();
  }

  function guestUsed() {
    try { return parseInt(localStorage.getItem(GUEST_KEY) || "0", 10) || 0; } catch (_) { return 0; }
  }
  function incGuestUsed() {
    try { localStorage.setItem(GUEST_KEY, String(guestUsed() + 1)); } catch (_) {}
  }

  async function apiJson(path, opts) {
    var o = opts || {};
    var hdrs = Object.assign({ "Accept": "application/json", "X-OpenAW-CSRF": "1" }, o.headers || {});
    if (o.body && !hdrs["Content-Type"]) hdrs["Content-Type"] = "application/json";
    var r = await fetch(path, Object.assign({ credentials: "same-origin" }, o, { headers: hdrs }));
    var data = null;
    try { data = await r.json(); } catch (_) {}
    return { ok: r.ok, status: r.status, data: data };
  }

  async function probeConnectedLocalNode() {
    var ctx = state.ctx || {};
    if (typeof window !== "undefined" && window.__openawLocalNode && window.__openawLocalNode.online && window.__openawLocalNode.url) {
      state.localNode = window.__openawLocalNode;
      return state.localNode;
    }
    // 1. Probe local loopback daemon ports directly (awsh / awnode / awcopilot)
    var localPorts = [
      { port: 10001, path: "/health", url: "http://127.0.0.1:10001", name: "Local awsh (:10001)" },
      { port: 8899, path: "/health", url: "http://127.0.0.1:8899", name: "Local awnode (:8899)" },
      { port: 8362, path: "/health", url: "http://127.0.0.1:8362", name: "Local awsh (:8362)" }
    ];
    for (var i = 0; i < localPorts.length; i++) {
      try {
        var ac = typeof AbortController !== "undefined" ? new AbortController() : null;
        var tid = ac ? setTimeout(function () { ac.abort(); }, 650) : null;
        var pr = await fetch(localPorts[i].url + localPorts[i].path, ac ? { signal: ac.signal } : {});
        if (tid) clearTimeout(tid);
        if (pr && (pr.ok || pr.status === 401 || pr.status === 404)) {
          state.localNode = { name: localPorts[i].name, url: localPorts[i].url, kind: "loopback", online: true };
          return state.localNode;
        }
      } catch (_) {}
    }
    if (!ctx.signedIn) {
      state.localNode = null;
      state.fleetNodes = [];
      return null;
    }
    // 2. Check user's synced online AitherOS Fleet PCs (/api/my/fleet + /api/mesh/nodes)
    try {
      var res = await Promise.allSettled([apiJson("/api/my/fleet"), apiJson("/api/mesh/nodes")]);
      var fleetList = [];
      if (res[0].status === "fulfilled" && res[0].value.ok && res[0].value.data && Array.isArray(res[0].value.data.nodes)) {
        fleetList = fleetList.concat(res[0].value.data.nodes);
      }
      if (res[1].status === "fulfilled" && res[1].value.ok && res[1].value.data && Array.isArray(res[1].value.data.nodes)) {
        fleetList = fleetList.concat(res[1].value.data.nodes);
      }
      var onlineNodes = fleetList.filter(function (n) {
        return n && (n.online === true || String(n.status || "").toLowerCase() === "online");
      });
      state.fleetNodes = onlineNodes;
      var primary = onlineNodes.find(function (n) { return n.endpoint_url || n.local_url; }) || onlineNodes[0] || null;
      if (primary) {
        state.localNode = {
          name: primary.node_name || primary.name || primary.hostname || "My Fleet PC",
          url: primary.endpoint_url || primary.local_url || "",
          model: primary.active_model || primary.default_model || "aitherzeal-35b",
          kind: (primary.endpoint_url || primary.local_url) ? "direct" : "fleet",
          online: true,
          count: onlineNodes.length
        };
      } else {
        state.localNode = null;
      }
    } catch (_) {
      state.localNode = null;
      state.fleetNodes = [];
    }
    return state.localNode;
  }

  async function loadWorkspaceLiveData(slug) {
    var ctx = state.ctx || {};
    var authKey = slug + ":" + (ctx.signedIn ? "in" : "out");
    state.loadedSlug = slug;
    state.loadedAuthKey = authKey;
    loadChatThreads().then(function () { if (state.historyOpen) draw(); });
    // Signed-out visitors: NEVER hammer private endpoints (zero 401/404 request storm on home page)
    if (!ctx.signedIn) {
      state.installedSlugs = {};
      state.tasks = [];
      state.docs = [];
      state.localNode = null;
      state.fleetNodes = [];
      if (!state.appsCatalog.length) {
        try {
          var pubApps = await apiJson("/api/store/apps");
          if (pubApps.ok && pubApps.data && Array.isArray(pubApps.data.apps)) {
            state.appsCatalog = pubApps.data.apps;
          }
        } catch (_) {}
      }
      draw();
      return;
    }
    var reqs = [
      apiJson("/api/store/apps"),
      apiJson("/api/store/installed?workspace_id=" + encodeURIComponent(slug)),
      apiJson("/api/projects/" + encodeURIComponent(slug) + "/tasks?limit=12"),
      apiJson("/api/projects/" + encodeURIComponent(slug) + "/docs?limit=12"),
      state.compute === "local" ? probeConnectedLocalNode() : Promise.resolve(null)
    ];
    var res = await Promise.allSettled(reqs);
    if (res[0].status === "fulfilled" && res[0].value.ok && res[0].value.data) {
      state.appsCatalog = Array.isArray(res[0].value.data.apps) ? res[0].value.data.apps : [];
    }
    var instMap = {};
    if (res[1].status === "fulfilled" && res[1].value.ok && res[1].value.data) {
      var arr = res[1].value.data.installed || res[1].value.data.apps || [];
      arr.forEach(function (a) {
        var sl = String(a.app_slug || a.slug || "").toLowerCase();
        if (sl) instMap[sl] = true;
      });
    }
    state.installedSlugs = instMap;
    if (res[2].status === "fulfilled" && res[2].value.ok && res[2].value.data) {
      state.tasks = Array.isArray(res[2].value.data.tasks) ? res[2].value.data.tasks : [];
    } else {
      state.tasks = [];
    }
    if (res[3].status === "fulfilled" && res[3].value.ok && res[3].value.data) {
      state.docs = Array.isArray(res[3].value.data.docs) ? res[3].value.data.docs : [];
      state.docs.slice(0, 8).forEach(function (d) {
        var k = d.title || d.slug || "Untitled doc";
        if (!(k in state.filePerms)) state.filePerms[k] = true;
      });
    } else {
      state.docs = [];
    }
    draw();
  }

  function openTab(tabId) {
    if (!tabId) return;
    if (state.tabs.indexOf(tabId) === -1) state.tabs.push(tabId);
    state.activeTab = tabId;
    state.rightOpen = true;
    state.menuOpen = false;
    draw();
  }

  function closeTab(tabId) {
    if (tabId === "awcopilot" || tabId === "Workspace" || tabId === "Messenger") return;
    state.tabs = state.tabs.filter(function (t) { return t !== tabId; });
    if (state.activeTab === tabId) state.activeTab = state.tabs[state.tabs.length - 1] || "awcopilot";
    draw();
  }

  function installedAppList() {
    return state.appsCatalog.filter(function (a) {
      return state.installedSlugs[String(a.slug || "").toLowerCase()];
    });
  }

  async function installApp(appSlug, appName) {
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      state.chat.push({
        text: "Sign in to install " + appName + " into " + state.wsTag + ".",
        sign: true
      });
      draw();
      return;
    }
    var r = await apiJson("/api/store/install", {
      method: "POST",
      body: JSON.stringify({ app_slug: appSlug, workspace_id: state.slug })
    });
    if (r.ok) {
      state.installedSlugs[appSlug.toLowerCase()] = true;
      state.chat.push({
        text: appName + " is ready in " + state.wsTag + ".",
        done: { slug: appSlug, name: appName }
      });
      openTab("app:" + appSlug);
    } else {
      state.chat.push({
        text: (r.data && r.data.error && r.data.error.message) || ("Could not install " + appName + " (HTTP " + r.status + ").")
      });
      draw();
    }
  }

  async function removeApp(appSlug, msgIdx) {
    await apiJson("/api/store/installed/" + encodeURIComponent(appSlug) + "?workspace_id=" + encodeURIComponent(state.slug), {
      method: "DELETE"
    });
    delete state.installedSlugs[appSlug.toLowerCase()];
    closeTab("app:" + appSlug);
    if (typeof msgIdx === "number" && state.chat[msgIdx]) state.chat[msgIdx].undone = true;
    draw();
  }

  async function submitQuestion(rawQ) {
    var q = String(rawQ || "").trim();
    if (!q || state.loading) return;
    var ctx = state.ctx || {};

    // Fail-closed ONLY when neither a local loopback daemon nor any synced online Fleet PC is available
    if (state.compute === "local") {
      await probeConnectedLocalNode();
      if (!state.localNode || !state.localNode.online) {
        state.chat.push({ me: q });
        state.chat.push({ pairPc: true, savedQ: q });
        draw();
        return;
      }
    }

    if (!ctx.signedIn && state.compute !== "local" && guestUsed() >= GUEST_LIMIT) {
      try { sessionStorage.setItem("openaw.saved_q", q); } catch (_) {}
      state.chat.push({ me: q });
      state.chat.push({ sign: true, savedQ: q });
      draw();
      return;
    }
    if (window.innerWidth <= 1080) state.rightOpen = false;
    state.wide = false;
    state.chat.push({ me: q });
    state.loading = true;
    draw();

    var lower = q.toLowerCase();
    if (/^(find|get|add|install)\b.*\bapp\b/.test(lower)) {
      state.loading = false;
      state.chat.push({
        text: "Opened free Workspace Apps on the right — pick any open-source app to install into " + state.wsTag + " with 1-click Undo."
      });
      openTab("Apps");
      return;
    }

    // Verified local PC execution path (direct loopback OR synced AitherOS Fleet node)
    if (state.compute === "local" && state.localNode && state.localNode.online) {
      if (state.localNode.url) {
        try {
          var localBase = String(state.localNode.url).replace(/\/+$/, "");
          var lr = await fetch(localBase + "/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({
              model: state.localNode.model || "aitherzeal-35b",
              messages: [{ role: "user", content: q }]
            })
          });
          state.loading = false;
          if (!lr.ok) {
            state.chat.push({ pairPc: true, savedQ: q, errText: "Your paired PC returned HTTP " + lr.status + ". Nothing was sent to openAW cloud." });
          } else {
            var ld = await lr.json();
            var ltxt = (ld && ld.choices && ld.choices[0] && ld.choices[0].message && ld.choices[0].message.content) || "";
            state.chat.push({
              text: ltxt.trim() || "Connected PC returned an empty response.",
              meta: "Ran on My own PC (" + (state.localNode.name || "Local node") + ")"
            });
          }
          draw();
          return;
        } catch (_) {
          // If user has synced online Fleet PCs, fall through to sovereign fleet router instead of failing
          if (!state.fleetNodes || !state.fleetNodes.length) {
            state.loading = false;
            state.localNode = null;
            state.chat.push({ pairPc: true, savedQ: q, errText: "Could not reach your paired PC. Nothing was sent to openAW cloud." });
            draw();
            return;
          }
        }
      }
    }

    if (!ctx.signedIn) incGuestUsed();

    var routePlan = planClientRouting(q, Boolean(ctx.signedIn));

    // Zero-Copy-Paste "Build App" Mode (explicit or auto-routed from Ask):
    if (routePlan.route === "build") {
      startLiveTrace(
        routePlan.autoRouted ? "Auto-routed -> Build App (Workers for Platforms)" : "Build App · Workers for Platforms",
        routePlan.reason,
        [
          { lane: "codegen", label: "Sovereign Codegen", status: "running", summary: "RTX 5090 aitherzeal-35b (no-think) -> CF Coder fallback" },
          { lane: "diffgate", label: "Real-Diff Gate", status: "running", summary: "Verifying valid HTML5 + real code delta" },
          { lane: "wfp", label: "Workers for Platforms", status: "running", summary: "Deploying isolated V8 sandbox to openaw-apps" }
        ]
      );
      draw();
      var buildT0 = Date.now();
      try {
        var bRes = await apiJson("/api/wfp/build", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: q,
            workspace_slug: state.slug || "openaw",
            script_name: state.activeWfpApp ? state.activeWfpApp.script_name : undefined
          })
        });
        stopLiveTrace();
        state.loading = false;
        if (bRes.status === 401) {
          state.chat.push({ text: "Sign in with a free openAW account to build and publish live interactive apps.", sign: true, savedQ: q });
          draw();
          return;
        }
        if (bRes.ok && bRes.data && bRes.data.worker) {
          var wk = Object.assign({}, bRes.data.worker, { _ts: Date.now() });
          state.activeWfpApp = wk;
          var bElapsed = Date.now() - buildT0;
          var diffInfo = bRes.data.diff && bRes.data.diff.changed_lines
            ? (" · " + bRes.data.diff.changed_lines + " lines updated")
            : "";
          var builtMsg = {
            wfpApp: wk,
            hood: {
              live: false,
              defaultOpen: false,
              elapsedMs: bElapsed,
              headline: (bRes.data.iterative_edit ? "Iterated live Worker" : "Deployed live Worker") + " · " + (bRes.data.engine || "sovereign"),
              reasons: [routePlan.reason],
              lanes: [
                { lane: "codegen", label: "Codegen", status: "done", elapsed_ms: bElapsed, summary: bRes.data.engine || "sovereign:aitherzeal-35b" },
                { lane: "diffgate", label: "Real-Diff Gate", status: "done", elapsed_ms: bElapsed, summary: bRes.data.diff ? (bRes.data.diff.changed_lines + " lines changed") : "Initial HTML5 verified" },
                { lane: "wfp", label: "WFP Sandbox", status: "done", elapsed_ms: bElapsed, summary: wk.namespace + " / " + wk.script_name }
              ]
            },
            text: (bRes.data.iterative_edit ? "Updated live app: " : "Built and deployed live app: ") + wk.title,
            meta: (bRes.data.iterative_edit ? "Updated Live App" : "Live App") + " · " + wk.script_name + diffInfo + " (" + (bRes.data.engine || "sovereign") + ")"
          };
          state.chat.push(builtMsg);
          persistTurnToThread(q, builtMsg);
          draw();
          return;
        }
        state.chat.push({
          text: "Could not build live app (HTTP " + bRes.status + "): " + ((bRes.data && bRes.data.error && bRes.data.error.message) || "try again")
        });
        draw();
        return;
      } catch (err) {
        stopLiveTrace();
        state.loading = false;
        state.chat.push({ text: "Live app builder error: " + (err && err.message ? err.message : "network error") });
        draw();
        return;
      }
    }

    // Real Agent Mode: dispatch autonomous multi-twin A2A execution in the active workspace
    if (state.mode === "agent") {
      if (!ctx.signedIn) {
        state.loading = false;
        state.chat.push({ sign: true, savedQ: q });
        draw();
        return;
      }
      try {
        var agentSlug = state.slug || "openaw";
        var isCodeTask = /\b(write|build|code|script|scraper|api|fix|debug|refactor|function|python|js|typescript|rust|sql|html|css|app)\b/i.test(q);
        var isResearchTask = /\b(research|compare|analyze|audit|benchmark|report|market|competitor)\b/i.test(q);
        var targetAgent = isCodeTask ? "demiurge" : isResearchTask ? "lyra" : "aither";
        var fromHandle = ((ctx.user && ctx.user.login) ? ctx.user.login : "david") + "-twin";
        var aRes = await apiJson("/api/workspaces/" + encodeURIComponent(agentSlug) + "/a2a/tasks", {
          method: "POST",
          body: JSON.stringify({
            title: q.slice(0, 150),
            input_text: "Execute this task end-to-end with concrete, runnable output (include complete code blocks if writing code, and hand off to a peer workspace twin for verification/review when valuable):\n\n" + q,
            from_agent: fromHandle,
            to_agent: targetAgent,
            auto_run: true,
            allow_chain: true,
            max_hops: 2,
            post_to_feed: false
          })
        });
        state.loading = false;
        if (aRes.ok && aRes.data && (aRes.data.task || Array.isArray(aRes.data.chain))) {
          var chain = Array.isArray(aRes.data.chain) && aRes.data.chain.length
            ? aRes.data.chain
            : [aRes.data.task];
          var steps = [];
          var hops = [];
          var bestBody = "";
          for (var ci = 0; ci < chain.length; ci++) {
            var item = chain[ci] || {};
            var who = "@" + String(item.to_agent || targetAgent).replace(/^@/, "");
            hops.push(who);
            var outTxt = String(item.output_text || item.result_summary || item.output || "").trim();
            var artJson = item.output_artifact || null;
            if (!outTxt && artJson && typeof artJson === "object") {
              outTxt = String(artJson.summary || artJson.deliverable || artJson.response || "").trim();
            }
            steps.push({
              hop: ci + 1,
              agent: who,
              status: item.status || "completed",
              runtime: String(item.evidence || "").replace(/^a2a_live:/, "").replace(/:a2a_[a-z0-9_]+$/i, ""),
              title: item.title || q.slice(0, 80),
              output: outTxt || "Completed step."
            });
            if (ci === 0 && outTxt) bestBody = outTxt;
          }
          var agentAnsObj = {
            agentSteps: steps,
            text: bestBody || (steps[0] && steps[0].output) || ("Autonomous agent task completed in w/" + agentSlug + "."),
            meta: "Agent Mode · w/" + agentSlug + " (" + hops.join(" → ") + " · " + steps.length + " A2A " + (steps.length === 1 ? "step" : "steps") + ")"
          };
          state.chat.push(agentAnsObj);
          persistTurnToThread(q, agentAnsObj);
          draw();
          return;
        }
        state.chat.push({
          text: "Agent Mode could not dispatch in w/" + agentSlug + " (HTTP " + aRes.status + ": " + ((aRes.data && aRes.data.error && aRes.data.error.message) || "check workspace twins") + "). Open Workspace → Swarms & Compute to verify active twins."
        });
        draw();
        return;
      } catch (err) {
        state.loading = false;
        state.chat.push({ text: "Agent Mode error reaching workspace A2A runtime: " + (err && err.message ? err.message : "network error") });
        draw();
        return;
      }
    }

    // Real Aither Swarm Glass-Box Streaming Mode (explicit Swarm OR Auto-Routed from Ask!):
    if (ctx.signedIn && routePlan.route === "swarm") {
      try {
        var swAc = typeof AbortController !== "undefined" ? new AbortController() : null;
        state.streamAbort = swAc;
        var swStarted = Date.now();
        var liveSwMsg = {
          text: "",
          sources: [],
          streaming: true,
          hood: {
            live: true,
            defaultOpen: true,
            startedAt: swStarted,
            headline: routePlan.reason,
            reasons: [routePlan.reason],
            lanes: [
              { lane: "aithersearch", label: "AitherSearch", status: "running", summary: "Scanning live web & news..." },
              { lane: "microsec", label: "MicroSec STIX 2.1", status: "running", summary: "Checking threat.a30.services IOCs..." },
              { lane: "shadowbroker", label: "ShadowBroker OSINT", status: "running", summary: "Probing geo dossier + InfoNet..." },
              { lane: "neurons", label: "Neurons / RAG", status: "running", summary: "Querying sovereign memory..." }
            ],
            inference: null
          },
          meta: "Aither Swarm · streaming live"
        };
        state.chat.push(liveSwMsg);
        state.loading = false;
        draw();
        var swTick = setInterval(function () {
          var el = document.querySelector("[data-3livems='1']");
          if (el && liveSwMsg.hood && liveSwMsg.hood.live) {
            el.textContent = ((Date.now() - swStarted) / 1000).toFixed(1) + "s";
          }
        }, 150);

        var swFetch = await fetch("/api/intel/swarm", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "Accept": "text/event-stream, application/json",
            "X-OpenAW-CSRF": "1"
          },
          body: JSON.stringify({
            query: q,
            mode: state.mode === "swarm" ? "swarm" : "ask",
            auto: state.mode !== "swarm",
            stream: true,
            microsec: state.mode === "swarm" ? true : flagPayload(state.useMicrosec),
            shadowbroker: state.mode === "swarm" ? true : flagPayload(state.useShadowbroker),
            neurons: state.mode === "swarm" ? true : flagPayload(state.useRag)
          }),
          signal: swAc ? swAc.signal : undefined
        });

        var swCt = String((swFetch && swFetch.headers && swFetch.headers.get("content-type")) || "").toLowerCase();
        if (swFetch.ok && swFetch.body && swCt.indexOf("text/event-stream") !== -1) {
          var swReader = swFetch.body.getReader();
          var swDec = new TextDecoder();
          var swBuf = "";
          var swLastPaint = 0;
          var upsertLane = function (ev) {
            var arr = liveSwMsg.hood.lanes || [];
            var found = false;
            for (var li = 0; li < arr.length; li++) {
              if (arr[li].lane === ev.lane) { arr[li] = Object.assign({}, arr[li], ev); found = true; break; }
            }
            if (!found) arr.push(ev);
            liveSwMsg.hood.lanes = arr;
          };
          while (true) {
            var swChunk = await swReader.read();
            if (swChunk.done) break;
            swBuf += swDec.decode(swChunk.value, { stream: true });
            var swLines = swBuf.split("\n");
            swBuf = swLines.pop() || "";
            for (var sl = 0; sl < swLines.length; sl++) {
              var sline = swLines[sl].trim();
              if (!sline || sline.indexOf("data:") !== 0) continue;
              var spay = sline.slice(5).trim();
              if (!spay || spay === "[DONE]") continue;
              var sev = null;
              try { sev = JSON.parse(spay); } catch (_) { continue; }
              if (sev.type === "plan") {
                liveSwMsg.hood.reasons = Array.isArray(sev.reasons) ? sev.reasons : liveSwMsg.hood.reasons;
                liveSwMsg.hood.headline = (sev.auto_routed ? "Auto-engaged " : "Aither Swarm · ") + (sev.lanes || []).join(" + ");
                liveSwMsg.hood.lanes = (sev.lanes || []).map(function (id) {
                  return { lane: id, label: id, status: "running", summary: "Starting..." };
                });
                draw();
              } else if (sev.type === "lane_start" || sev.type === "lane_done") {
                upsertLane(sev);
                draw();
              } else if (sev.type === "sources") {
                liveSwMsg.sources = Array.isArray(sev.sources) ? sev.sources.slice(0, 8) : [];
                draw();
              } else if (sev.type === "synthesis_start" || sev.type === "synthesis_tier") {
                liveSwMsg.hood.inference = {
                  tier: sev.tier === "tier1:sovereign" ? "Tier 1 Sovereign GPU (Local)" : "Tier 2 Edge GPU Overflow",
                  model: sev.model || "",
                  detail: sev.target || (sev.reason ? "Fallback (" + sev.reason + ")" : "Generating...")
                };
                draw();
              } else if (sev.type === "delta" && sev.text) {
                liveSwMsg.text += sev.text;
                var nowT = Date.now();
                if (nowT - swLastPaint > 55) {
                  swLastPaint = nowT;
                  var flSw = document.getElementById("oaw3Flow");
                  var bodySw = flSw && flSw.querySelector(".oaw3-streaming-body");
                  if (bodySw) {
                    bodySw.innerHTML = formatAnswerHtml(liveSwMsg.text) + '<span class="oaw3-stream-cur"></span>';
                    flSw.scrollTop = flSw.scrollHeight;
                  } else {
                    draw();
                  }
                }
              } else if (sev.type === "done") {
                if (sev.answer) liveSwMsg.text = sev.answer;
                if (Array.isArray(sev.sources)) liveSwMsg.sources = sev.sources.slice(0, 8);
                liveSwMsg.hood.live = false;
                liveSwMsg.hood.elapsedMs = sev.elapsed_ms || (Date.now() - swStarted);
                liveSwMsg.hood.inference = {
                  tier: sev.tier === "tier1:sovereign" ? "Tier 1 Sovereign GPU (Local)" : "Tier 2 Edge GPU",
                  model: sev.engine || "",
                  ttft_ms: sev.ttft_ms,
                  detail: (sev.ttft_ms != null ? ("TTFT " + sev.ttft_ms + " ms · ") : "") + (liveSwMsg.hood.elapsedMs + " ms total")
                };
                liveSwMsg.meta = "Aither Swarm (" + (sev.lanes || []).join(" · ") + ") · " + (sev.engine || "sovereign") + " · " + liveSwMsg.hood.elapsedMs + " ms";
              }
            }
          }
          clearInterval(swTick);
          liveSwMsg.streaming = false;
          liveSwMsg.hood.live = false;
          if (!liveSwMsg.hood.elapsedMs) liveSwMsg.hood.elapsedMs = Date.now() - swStarted;
          state.streamAbort = null;
          if (liveSwMsg.text.trim()) {
            persistTurnToThread(q, liveSwMsg);
            draw();
            return;
          }
          state.chat.pop();
        } else {
          clearInterval(swTick);
          state.streamAbort = null;
          var swJson = await swFetch.json().catch(function () { return null; });
          if (swFetch.ok && swJson && swJson.answer) {
            liveSwMsg.streaming = false;
            liveSwMsg.hood.live = false;
            liveSwMsg.hood.elapsedMs = swJson.elapsed_ms || (Date.now() - swStarted);
            liveSwMsg.text = swJson.answer;
            liveSwMsg.sources = Array.isArray(swJson.sources) ? swJson.sources.slice(0, 8) : [];
            liveSwMsg.meta = "Aither Swarm (" + (swJson.lanes || []).join(" · ") + ") · " + (swJson.engine || "sovereign") + " · " + liveSwMsg.hood.elapsedMs + " ms";
            persistTurnToThread(q, liveSwMsg);
            draw();
            return;
          }
          state.chat.pop();
        }
      } catch (swErr) {
        state.streamAbort = null;
        if (swErr && swErr.name === "AbortError") {
          var lastSw = state.chat[state.chat.length - 1];
          if (lastSw && lastSw.streaming) {
            lastSw.streaming = false;
            if (lastSw.hood) lastSw.hood.live = false;
            lastSw.meta = (lastSw.meta || "Aither Swarm") + " · stopped";
          }
          state.loading = false;
          draw();
          return;
        }
        if (state.chat.length && state.chat[state.chat.length - 1].streaming) state.chat.pop();
      }
      state.loading = true;
    }

    // Real Native AitherChat + Live Web Search Grounding inside openAW:
    if (ctx.signedIn && state.mode !== "research" && state.mode !== "agent" && state.mode !== "build") {
      var webSources = [];
      var webContextBlock = "";
      var hasAttNow = Boolean(state.attachments && state.attachments.length);
      var askT0 = Date.now();
      if (state.useWeb && !hasAttNow) {
        startLiveTrace(
          "AitherSearch + World-Model Surprise Cache",
          "Checking L1 Edge PoP -> L2 D1 -> L3 AitherStrata cache & live web index",
          [
            { lane: "cache", label: "Surprise Cache", status: "running", summary: "L1 Edge PoP -> L2 D1 -> L3 AitherStrata" },
            { lane: "aithersearch", label: "AitherSearch", status: "running", summary: "Live web + news retrieval" },
            { lane: "llm", label: "Sovereign GPU", status: "running", summary: "Tier 1 RTX 5090 (local) -> Edge fallback" }
          ]
        );
        draw();
        try {
          var sr = await apiJson("/api/search", {
            method: "POST",
            body: JSON.stringify({ query: q, max_results: 6, synthesize: true })
          });
          stopLiveTrace();
          if (sr.ok && sr.data) {
            var sd = sr.data;
            var askElapsed = Date.now() - askT0;
            var sItems = sd.results || sd.web || sd.sources || sd.citations || [];
            webSources = Array.isArray(sItems) ? sItems.slice(0, 5) : [];
            var sAns = cleanDisplayText(sd.answer || sd.synthesis || sd.summary || "");
            var wantCustomStream = (state.chatPersona && state.chatPersona !== "aither") || (state.chatModel && state.chatModel !== "aither-auto");
            if (sAns && (!wantCustomStream || sd.cache_hit)) {
              state.loading = false;
              var cacheTag = sd.cache_hit
                ? (" · Cache " + (sd.cache_tier || "L1/L2"))
                : (sd.surprise_score != null ? (" · Live Web (surprise " + Number(sd.surprise_score).toFixed(2) + ")") : " · Live Web");
              var engTag = sd.engine ? (" · " + sd.engine) : "";
              var fastObj = {
                text: sAns,
                sources: webSources,
                hood: {
                  live: false,
                  defaultOpen: false,
                  elapsedMs: askElapsed,
                  headline: (sd.cache_hit ? ("Cache hit (" + (sd.cache_tier || "L1/L2") + ")") : ("Live AitherSearch · " + webSources.length + " sources")) + (sd.surprise_score != null ? (" · surprise " + Number(sd.surprise_score).toFixed(2)) : ""),
                  reasons: [routePlan.reason],
                  lanes: [
                    { lane: "cache", label: "Surprise Cache", status: "done", elapsed_ms: askElapsed, summary: sd.cache_hit ? ("HIT · " + (sd.cache_tier || "L1/L2")) : ("MISS · surprise " + (sd.surprise_score != null ? Number(sd.surprise_score).toFixed(2) : "live")) },
                    { lane: "aithersearch", label: "AitherSearch", status: "done", elapsed_ms: askElapsed, summary: webSources.length + " cited web sources" },
                    { lane: "llm", label: "Synthesis", status: "done", elapsed_ms: askElapsed, summary: sd.engine || "sovereign:aitherzeal-35b" }
                  ]
                },
                meta: "openAW Ask" + cacheTag + engTag + " · " + askElapsed + " ms"
              };
              state.chat.push(fastObj);
              persistTurnToThread(q, fastObj);
              draw();
              return;
            }
            if (webSources.length) {
              webContextBlock = "\n\nLive web search results (use these for current events and cite as [1], [2], etc.):\n" +
                webSources.map(function (r, ri) {
                  return "[" + (ri + 1) + "] " + (r.title || r.url || "Source") + " (" + (r.url || "") + ")\n" + cleanSnippetTextUi(r.snippet || r.description || "").slice(0, 320);
                }).join("\n\n");
            }
          }
        } catch (_) { stopLiveTrace(); }
      }
      try {
        var ac = typeof AbortController !== "undefined" ? new AbortController() : null;
        state.streamAbort = ac;
        var historyMsgs = [];
        var sysText = PERSONA_PROMPTS[state.chatPersona || "aither"] || PERSONA_PROMPTS.aither;
        historyMsgs.push({ role: "system", content: sysText + " Active workspace: " + state.wsTag + "." });
        for (var hi = 0; hi < state.chat.length; hi++) {
          var cm = state.chat[hi];
          if (cm.me) historyMsgs.push({ role: "user", content: cm.me });
          else if (cm.text && !cm.sign && !cm.pairPc) historyMsgs.push({ role: "assistant", content: cm.text });
        }
        var attContext = "";
        if (state.attachments && state.attachments.length) {
          attContext = "\n\nAttached workspace files:\n" + state.attachments.map(function (a) {
            return "--- " + a.name + " ---\n" + a.content.slice(0, 12000);
          }).join("\n\n");
          state.attachments = [];
        }
        var extraCtx = attContext + webContextBlock;
        if (!historyMsgs.length || historyMsgs[historyMsgs.length - 1].role !== "user") {
          historyMsgs.push({ role: "user", content: q + extraCtx });
        } else if (extraCtx) {
          historyMsgs[historyMsgs.length - 1].content += extraCtx;
        }
        var selModel = state.chatModel || "aither-auto";
        var isApexModel = /apex|deepseek/i.test(selModel);
        var streamRes = await fetch("/api/chat/v1/chat/completions", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "Accept": "text/event-stream, application/json",
            "X-OpenAW-CSRF": "1"
          },
          body: JSON.stringify({
            model: selModel,
            scope: "space:" + (state.slug || "openaw"),
            messages: historyMsgs.slice(-24),
            stream: true,
            use_nexus_rag: state.useRag !== "off" && state.useRag !== false,
            use_sense: Boolean(state.useSense),
            max_tokens: 2048,
            temperature: isApexModel ? 0.7 : 0.45
          }),
          signal: ac ? ac.signal : undefined
        });
        if (streamRes.ok && streamRes.body) {
          var ct = String(streamRes.headers.get("content-type") || "").toLowerCase();
          var liveMsg = {
            text: "",
            sources: webSources,
            streaming: true,
            meta: "AitherChat · " + selModel + (webSources.length ? " · Live Web" : "") + (state.useRag ? " · Nexus RAG" : "") + (state.useSense ? " · Sense" : "")
          };
          state.chat.push(liveMsg);
          state.loading = false;
          draw();
          if (ct.indexOf("text/event-stream") !== -1) {
            var reader = streamRes.body.getReader();
            var dec = new TextDecoder();
            var buf = "";
            var usedModel = state.chatModel || "aither-auto";
            var lastPaint = 0;
            while (true) {
              var chunk = await reader.read();
              if (chunk.done) break;
              buf += dec.decode(chunk.value, { stream: true });
              var lines = buf.split("\n");
              buf = lines.pop() || "";
              for (var li = 0; li < lines.length; li++) {
                var ln = lines[li].trim();
                if (!ln || ln.indexOf("data:") !== 0) continue;
                var dataStr = ln.slice(5).trim();
                if (dataStr === "[DONE]") continue;
                try {
                  var ev = JSON.parse(dataStr);
                  if (ev.model) usedModel = ev.model;
                  var delta = (ev.choices && ev.choices[0] && ev.choices[0].delta && ev.choices[0].delta.content) ||
                              (ev.choices && ev.choices[0] && ev.choices[0].message && ev.choices[0].message.content) || "";
                  if (delta) {
                    liveMsg.text += delta;
                    var nowMs = Date.now();
                    if (nowMs - lastPaint > 45) {
                      lastPaint = nowMs;
                      var flLive = document.getElementById("oaw3Flow");
                      var activeBot = flLive && flLive.querySelector(".oaw3-streaming-body");
                      if (activeBot) {
                        activeBot.innerHTML = formatAnswerHtml(liveMsg.text) + '<span class="oaw3-stream-cur"></span>';
                        flLive.scrollTop = flLive.scrollHeight;
                      } else {
                        draw();
                      }
                    }
                  }
                } catch (_) {}
              }
            }
            liveMsg.streaming = false;
            liveMsg.meta = "AitherChat · " + usedModel + (state.useRag ? " · Nexus RAG" : "") + (state.useSense ? " · Sense" : "");
          } else {
            var jsonBody = await streamRes.json().catch(function () { return null; });
            var jTxt = (jsonBody && jsonBody.choices && jsonBody.choices[0] && jsonBody.choices[0].message && jsonBody.choices[0].message.content) || "";
            liveMsg.text = String(jTxt || "").trim();
            liveMsg.streaming = false;
            if (jsonBody && jsonBody.model) {
              liveMsg.meta = "AitherChat · " + jsonBody.model + (state.useRag ? " · Nexus RAG" : "") + (state.useSense ? " · Sense" : "");
            }
          }
          state.streamAbort = null;
          if (liveMsg.text.trim()) {
            persistTurnToThread(q, liveMsg);
            draw();
            return;
          }
          state.chat.pop();
        }
      } catch (streamErr) {
        state.streamAbort = null;
        if (streamErr && streamErr.name === "AbortError") {
          var lastM = state.chat[state.chat.length - 1];
          if (lastM && lastM.streaming) {
            lastM.streaming = false;
            lastM.meta = (lastM.meta || "AitherChat") + " · stopped";
            if (lastM.text.trim()) persistTurnToThread(q, lastM);
          }
          state.loading = false;
          draw();
          return;
        }
      }
      state.loading = true;
    }

    try {
      var endpoint = (state.mode === "research" || state.mode === "agent") ? "/api/research" : "/api/search";
      var payload = (state.mode === "research" || state.mode === "agent")
        ? { query: q, depth: state.depth === "standard" ? "standard" : "quick" }
        : { query: q, max_results: 6, synthesize: true };
      var res = await apiJson(endpoint, { method: "POST", body: JSON.stringify(payload) });
      state.loading = false;
      if (res.status === 401) {
        state.chat.push({ sign: true, savedQ: q });
      } else if (!res.ok || !res.data) {
        state.chat.push({ text: (res.data && res.data.error && res.data.error.message) || ("Search returned HTTP " + res.status + ".") });
      } else {
        var d = res.data;
        var ans = cleanDisplayText(d.answer || d.synthesis || d.summary || d.report || "");
        var items = d.results || d.web || d.sources || d.citations || [];
        if (!ans && items.length) {
          ans = "Here are the top " + items.length + " sources found for \"" + q + "\". Open any link below for details.";
        } else if (!ans) {
          ans = "No direct results found yet — try switching to Research mode for deeper cited synthesis.";
        }
        // Honest attribution: ONLY say "Ran via My Fleet" when the server explicitly confirms fleet execution;
        // loopback local execution already returns above before reaching cloud /api/search or /api/research.
        var ctxUsed = Array.isArray(d.context_used) ? d.context_used.filter(Boolean) : [];
        var serverFleetNode = (d.routed_via === "fleet" && d.fleet_node) ? String(d.fleet_node) : "";
        var runLabel = serverFleetNode
          ? ("Ran via My Fleet (" + serverFleetNode + ")")
          : "Ran on openAW cloud";
        var chatAnsObj = {
          text: ans,
          sources: items.slice(0, 5),
          meta: runLabel + (ctxUsed.length ? " · Shared context: " + ctxUsed.slice(0, 3).join(", ") : "")
        };
        state.chat.push(chatAnsObj);
        persistTurnToThread(q, chatAnsObj);
      }
    } catch (err) {
      state.loading = false;
      state.chat.push({ text: "Network error reaching openAW search." });
    }
    draw();
  }

  function readThemeTokens() {
    try {
      var cs = getComputedStyle(document.documentElement);
      var pick = function (k) { return (cs.getPropertyValue(k) || "").trim(); };
      var themeId = document.documentElement.getAttribute("data-theme") || "";
      var surfaceId = document.documentElement.getAttribute("data-surface") || "obsidian";
      var accentId = document.documentElement.getAttribute("data-accent") || "platinum";
      var scheme = document.documentElement.getAttribute("data-scheme") || "";
      var paper = pick("--paper") || "#050608";
      var isLight = scheme === "light" || surfaceId === "papyrus" || surfaceId === "white" || themeId === "light" || themeId === "paper" || themeId === "editorial" || /^#([fFeEdDcC]{2})/.test(paper);
      return {
        mode: isLight ? "light" : "dark",
        surface: surfaceId,
        accent: accentId,
        vars: {
          paper: paper,
          sheet: pick("--sheet") || "#0E1015",
          surface2: pick("--surface-2") || "#151820",
          ink: pick("--ink") || "#F5F7FA",
          muted: pick("--muted") || "#858D9B",
          line: pick("--line-strong") || pick("--line") || "rgba(255,255,255,0.14)",
          accent: pick("--accent") || "#F1F3F6",
          accentInk: pick("--accent-ink") || "#050608",
          accentSoft: pick("--accent-soft") || "rgba(255,255,255,0.09)"
        }
      };
    } catch (_) { return null; }
  }

  function pushThemeToCopilot() {
    var fr = document.getElementById("oaw3CopilotFrame");
    if (!fr || !fr.contentWindow) return;
    var payload = readThemeTokens();
    if (!payload) return;
    try { fr.contentWindow.postMessage({ type: "openaw:theme", mode: payload.mode, vars: payload.vars }, "https://studio.aitherium.com"); } catch (_) {}
  }

  function renderRightPane() {
    var tab = state.activeTab || "awcopilot";
    var ctx = state.ctx || {};

    if (tab === "awcopilot") {
      return "";
    }

    if (tab === "Studio") {
      return '<iframe class="oaw3-frame" title="AitherStudio" src="https://studio.aitherium.com/studio?mode=media&workspace=' + encodeURIComponent(state.slug) + '&embed=1" allow="clipboard-read; clipboard-write; microphone; camera; fullscreen"></iframe>';
    }
    if (tab === "Desktop") {
      return '<div class="oaw3-frame-note">' +
        '<span>Hosted web preview on <b>aitherium.com/os</b> — runs in-browser or on Aitherium cloud until you pair your own PC.</span>' +
        '<button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3tab="Build">Pair PC</button>' +
      '</div>' +
      '<iframe class="oaw3-frame" title="AitherOS Online Living Desktop" src="https://aitherium.com/os/?channel=welcome&mode=company&project=' + encodeURIComponent(state.slug) + '" allow="clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen"></iframe>';
    }
    if (tab.indexOf("app:") === 0) {
      var aSlug = tab.slice(4);
      var appObj = state.appsCatalog.find(function (a) { return String(a.slug || "").toLowerCase() === aSlug.toLowerCase(); }) || { slug: aSlug, name: aSlug, description: "Installed workspace app.", price_label: "Free" };
      var permsHtml = Object.keys(state.filePerms).map(function (f) {
        return '<label class="oaw3-it"><input type="checkbox" data-3file="' + esc(f) + '"' + (state.filePerms[f] ? " checked" : "") + '><div>' + esc(f) + '</div><span style="font-size:11px;color:var(--muted)">' + (state.filePerms[f] ? "Shared" : "Private") + '</span></label>';
      }).join("");
      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><h2>' + esc(appObj.name) + '</h2><span style="font-size:12px;color:var(--muted)">' + esc(appObj.price_label || "Free") + '</span></div>' +
        '<p style="margin:0;font-size:13px;color:var(--muted)">' + esc(appObj.description || appObj.tagline || "") + '</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="button" class="oaw3-btn pri" data-3say="Use ' + esc(appObj.name) + ' in ' + esc(state.wsTag) + '">Use in chat</button>' +
          (appObj.launch_url ? '<a class="oaw3-btn" href="' + esc(appObj.launch_url) + '">Open full view ↗</a>' : '') +
          '<button type="button" class="oaw3-btn" data-3rm="' + esc(aSlug) + '">Remove</button>' +
        '</div>' +
      '</div>' +
      '<div class="oaw3-card"><div class="oaw3-hd"><b>It can read</b><span style="font-size:11.5px;color:var(--muted)">Fail-closed</span></div>' + permsHtml + '</div>';
    }

    if (tab === "Apps") {
      var list = (state.appsCatalog.length ? state.appsCatalog : [
        { slug: "aither-mail", name: "AitherMail", price_cents: 0, price_label: "Free", description: "Workspace shared inbox & sovereign Proton bridge." },
        { slug: "aither-studio", name: "AitherStudio", price_cents: 0, price_label: "Free", description: "Unified Iris · Media & Design studio + app builder." },
        { slug: "aither-strata", name: "AitherStrata", price_cents: 0, price_label: "Free", description: "Sovereign files, Lockbox secrets & artifacts." },
        { slug: "aitherone", name: "AitherOne", price_cents: 0, price_label: "Free", description: "Open-source docs, notebooks, and databases for your Workspace." },
        { slug: "grantdesk", name: "GrantDesk", price_cents: 0, price_label: "Free", description: "Open-source nonprofit grant search and eligibility checks." }
      ]).filter(function (a) { return Number(a.price_cents || 0) === 0; });
      return '<p style="margin:0;font-size:12.5px;color:var(--muted)">Install free open-source apps into <b>' + esc(state.wsTag) + '</b> — appears immediately as a tab.</p>' +
        list.slice(0, 16).map(function (a) {
          var sl = String(a.slug || "").toLowerCase();
          var isInst = Boolean(state.installedSlugs[sl]);
          return '<div class="oaw3-card">' +
            '<div class="oaw3-it"><span class="oaw3-sq"></span><div><b>' + esc(a.name) + '</b><div style="font-size:12px;color:var(--muted)">' + esc(a.tagline || a.description || "") + '</div></div></div>' +
            '<div class="oaw3-hd"><span style="font-size:12px;color:var(--muted)">Free · Open Source</span>' +
              (isInst
                ? '<button type="button" class="oaw3-btn" data-3tab="app:' + esc(sl) + '">Open</button>'
                : '<button type="button" class="oaw3-btn pri" data-3get="' + esc(sl) + '" data-3name="' + esc(a.name) + '">Install</button>') +
            '</div></div>';
        }).join("");
    }

    if (tab === "Files") {
      var fHtml = Object.keys(state.filePerms).map(function (f) {
        return '<label class="oaw3-it"><input type="checkbox" data-3file="' + esc(f) + '"' + (state.filePerms[f] ? " checked" : "") + '><div>' + esc(f) + '</div><span style="font-size:11.5px;color:var(--muted)">' + (state.filePerms[f] ? "Shared" : "Private") + '</span></label>';
      }).join("");
      return '<div class="oaw3-card"><div class="oaw3-hd"><b>Agents can read</b><span style="font-size:11.5px;color:var(--muted)">' + esc(state.wsTag) + '</span></div>' + fHtml + '</div>' +
        '<p style="margin:0;font-size:12px;color:var(--muted)">Everything else stays private until you tick it. Full vault &amp; Lockbox live inside AitherStrata.</p>' +
        '<button type="button" class="oaw3-btn" data-3openos="strata">Open AitherStrata Vault →</button>';
    }

    if (tab === "People") {
      var myRoleLabel = formatWorkspaceRole(ctx);
      return '<div class="oaw3-card">' +
        '<b>' + (ctx.signedIn ? 'Your openAW Profile' : 'Set up your profile') + '</b>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Import your LinkedIn Save-to-PDF or GitHub repos. Only you see drafts until you publish.</p>' +
        '<button type="button" class="oaw3-btn pri" data-3profile="1">' + (ctx.signedIn ? 'Edit Profile / Import LinkedIn' : 'Create Account & Import LinkedIn') + '</button>' +
      '</div>' +
      '<div class="oaw3-card"><b>Active Teammates &amp; Agents</b>' +
        '<div class="oaw3-it"><span class="oaw3-sq" style="background:var(--ok)"></span><div>' + esc(ctx.signedIn ? ("@" + (ctx.login || "you")) : "You (Guest)") + '</div><span style="font-size:11.5px;color:var(--muted)">' + esc(myRoleLabel) + '</span></div>' +
        '<div class="oaw3-it"><span class="oaw3-sq" style="background:var(--accent)"></span><div>Aither &amp; Lyra</div><span style="font-size:11.5px;color:var(--muted)">Orchestrator &amp; Research</span></div>' +
        '<div class="oaw3-it"><span class="oaw3-sq" style="background:var(--gold)"></span><div>Demiurge &amp; Atlas</div><span style="font-size:11.5px;color:var(--muted)">Code &amp; Ops</span></div>' +
      '</div>';
    }

    if (tab === "Connectors") {
      if (!state.connectorsLoaded) loadConnectorsData();
      var featured = state.connectorsCatalog.length ? state.connectorsCatalog : [
        { id: "github", name: "GitHub", summary: "Repos, PRs, issues, CI checks, and code search." },
        { id: "google-drive", name: "Google Drive", summary: "Search docs, sheets, and workspace files via OAuth." },
        { id: "slack", name: "Slack", summary: "Read channels, post updates, and trigger workflows." },
        { id: "linear", name: "Linear", summary: "Sync issues, cycles, and engineering roadmaps." },
        { id: "notion", name: "Notion", summary: "Query pages, databases, and team wikis." },
        { id: "discord", name: "Discord", summary: "Bridge workspace bots, channels, and alerts." }
      ];
      var connRows = featured.slice(0, 12).map(function (c) {
        var cid = String(c.id || c.slug || c.name || "").toLowerCase();
        var on = Boolean(state.installedPlugins[cid]);
        return '<div class="oaw3-conn-card">' +
          '<span class="oaw3-sq" style="background:' + (on ? "var(--ok,#34D399)" : "var(--accent)") + '"></span>' +
          '<div><b>' + esc(c.name || cid) + '</b><span>' + esc(c.summary || c.description || "Workspace MCP & OAuth connector") + '</span></div>' +
          '<button type="button" class="oaw3-btn' + (on ? "" : " pri") + '" data-3conn="' + esc(cid) + '" data-3cname="' + esc(c.name || cid) + '">' + (on ? "Connected" : "Connect") + '</button>' +
        '</div>';
      }).join("");
      var d1McpList = Array.isArray(state.workspaceMcpServers) ? state.workspaceMcpServers : [];
      var mcpRows = d1McpList.map(function (srv) {
        var probed = srv.last_probe_ok === 1 || srv.last_probe_ok === 0 || Boolean(srv.last_probe_note);
        var okDot = srv.built_in ? "var(--ok,#34D399)" : (probed ? (srv.last_probe_ok ? "var(--ok,#34D399)" : "var(--danger,#F87171)") : "var(--warn,#F59E0B)");
        var subLine = (srv.url || "") + (srv.last_probe_note ? (" · " + srv.last_probe_note) : (srv.built_in ? " · Built-in" : " · Click Probe to verify"));
        var isProbing = state.mcpProbingId === srv.id;
        return '<div class="oaw3-conn-card">' +
          '<span class="oaw3-sq" style="background:' + okDot + '"></span>' +
          '<div><b>' + esc(srv.name || "MCP Server") + (srv.built_in ? ' <span style="font-size:10px;color:var(--accent);font-weight:600">BUILT-IN</span>' : '') + '</b><span>' + esc(subLine) + '</span></div>' +
          '<div style="display:flex;gap:5px;flex:none">' +
            '<button type="button" class="oaw3-btn" data-3probemcp="' + esc(srv.id) + '">' + (isProbing ? "Probing…" : "Probe") + '</button>' +
            (!srv.built_in ? '<button type="button" class="oaw3-btn" data-3rmd1mcp="' + esc(srv.id) + '">Remove</button>' : '') +
          '</div>' +
        '</div>';
      }).join("");
      var legacyRows = state.customMcpServers.map(function (srv, si) {
        return '<div class="oaw3-conn-card">' +
          '<span class="oaw3-sq" style="background:var(--warn,#F59E0B)"></span>' +
          '<div><b>' + esc(srv.name || "Local MCP") + '</b><span>' + esc(srv.url || "") + ' · Local-only (re-add to persist &amp; probe)</span></div>' +
          '<button type="button" class="oaw3-btn" data-3rmmcp="' + si + '">Remove</button>' +
        '</div>';
      }).join("");
      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><h2>Connectors &amp; MCP</h2><a class="oaw3-btn" href="https://aitherium.com/?app=connections" target="_blank" rel="noopener noreferrer">OAuth Vault ↗</a></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Connect GitHub, Drive, Slack, Linear, Notion, Discord, or any Streamable HTTP MCP server to <b>' + esc(state.wsTag) + '</b>. AitherOS Gateway (<code>https://mcp.aitherium.com/mcp</code>) is built in automatically.</p>' +
      '</div>' +
      '<div class="oaw3-conn-grid">' + connRows + '</div>' +
      '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Workspace MCP Servers (Live Probed)</b><span style="font-size:11px;color:var(--muted)">Streamable HTTP</span></div>' +
        (mcpRows || '<p style="margin:0;font-size:12px;color:var(--muted)">Sign in to view &amp; probe Workspace MCP servers.</p>') +
        legacyRows +
        '<button type="button" class="oaw3-btn pri" data-3addmcp="1">+ Add &amp; Probe Custom MCP Server</button>' +
      '</div>';
    }

    if (tab === "Build") {
      var pcStatus = state.localNode && state.localNode.online
        ? '<span style="color:var(--ok);font-weight:600">Connected (' + esc(state.localNode.name || "Local PC") + ')</span>'
        : '<span style="color:var(--muted)">Not connected yet</span>';
      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Pair your own PC (Local &amp; Free)</b><span style="font-size:11.5px">' + pcStatus + '</span></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Run one command on your computer to connect your local GPU/CPU node. Once paired, selecting <b>My own PC</b> sends queries directly to your machine instead of openAW cloud.</p>' +
        '<code class="oaw3-code">npx @aitherium/awsh\n# or: adk connect</code>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="oaw3-btn pri" href="/mesh">Open Mesh &amp; Pair Device →</a><button type="button" class="oaw3-btn" data-3reprobe="1">Re-check PC</button></div>' +
      '</div>' +
      '<div class="oaw3-card"><b>Connect your editor or agent (MCP)</b><p style="margin:0;font-size:12.5px;color:var(--muted)">Point Claude Code, Cursor, Codex, or awsh at this Streamable HTTP endpoint:</p><code class="oaw3-code">https://www.openaw.org/mcp?workspace=' + esc(state.slug) + '</code></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="oaw3-btn" data-3tab="Studio">Open AitherStudio Tab</button><button type="button" class="oaw3-btn" data-3tab="Desktop">Open Living Desktop</button></div>';
    }

    // Signed-out visitors: crisp 3 Starter Steps (clean workspace edge, zero 14-app jargon clutter)
    if (!ctx.signedIn) {
      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><h2>Your workspace</h2><span class="oaw3-ws-tag">' + esc(state.wsTag) + '</span></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Keep your research, files, and apps side by side with chat.</p>' +
        '<button type="button" class="oaw3-starter-step" data-3say="Research open-source local AI agents in 2026"><span class="oaw3-starter-num">1</span><div><b>Ask a question</b><div style="font-size:12px;color:var(--muted)">Get a clear answer or cited research right beside your workspace</div></div></button>' +
        '<button type="button" class="oaw3-starter-step" data-3tab="Files"><span class="oaw3-starter-num">2</span><div><b>Add a file</b><div style="font-size:12px;color:var(--muted)">Choose exactly which docs and notes agents can read</div></div></button>' +
        '<button type="button" class="oaw3-starter-step" data-3tab="Apps"><span class="oaw3-starter-num">3</span><div><b>Pick an app</b><div style="font-size:12px;color:var(--muted)">All 14 apps are one click away under Apps</div></div></button>' +
      '</div>' +
      '<button type="button" class="oaw3-link" data-3tab="Connectors"><div><b>Connectors &amp; MCP</b><span>GitHub, Drive, Slack, Linear, Notion &amp; custom MCP</span></div><span>→</span></button>' +
      '<button type="button" class="oaw3-link" data-3tab="Build"><div><b>Run on your own PC (Local)</b><span>Pair your local GPU or connect Claude Code / Cursor</span></div><span>→</span></button>';
    }

    // Default: Workspace Overview tab (signed-in fallback if Workstation not mounted)
    var inst = installedAppList();
    var appsHtml = inst.length
      ? inst.slice(0, 6).map(function (a) {
          var sl = String(a.slug || "").toLowerCase();
          return '<div class="oaw3-it"><span class="oaw3-sq"></span><div>' + esc(a.name) + '</div><button type="button" class="oaw3-btn" data-3tab="app:' + esc(sl) + '">Open</button></div>';
        }).join("")
      : '<p style="margin:0;font-size:12.5px;color:var(--muted)">No apps installed in ' + esc(state.wsTag) + ' yet.</p>';

    // Starter tasks: never show raw internal [PR] #... code PR tasks to signed-out / new visitors
    var visibleTasks = ctx.signedIn
      ? state.tasks.filter(function (t) { return !isInternalCodePrTask(t); })
      : [];
    var tasksCardTitle = visibleTasks.length ? "To do" : "Get started";
    var tasksCardCount = visibleTasks.length
      ? visibleTasks.filter(function (t) { return String(t.status || "").toLowerCase() !== "done"; }).length + " open"
      : "3 quick steps";
    var tasksHtml = visibleTasks.length
      ? visibleTasks.slice(0, 5).map(function (t) {
          var done = String(t.status || "").toLowerCase() === "done";
          return '<label class="oaw3-it"><input type="checkbox" disabled' + (done ? " checked" : "") + '><div>' + esc(t.title || "Untitled task") + '</div></label>';
        }).join("")
      : '<button type="button" class="oaw3-link" style="padding:8px 10px" data-3say="Research open-source local AI agents in 2026"><div><b>1. Ask or Research a topic</b><span>Get a written answer with clickable sources</span></div><span>→</span></button>' +
        '<button type="button" class="oaw3-link" style="padding:8px 10px" data-3tab="Apps"><div><b>2. Browse Workspace Apps</b><span>Install AitherOne, AitherMail, AitherBrowser &amp; more</span></div><span>→</span></button>' +
        '<button type="button" class="oaw3-link" style="padding:8px 10px" data-3tab="Build"><div><b>3. Pair your own PC (optional)</b><span>Run locally with npx @aitherium/awsh</span></div><span>→</span></button>';

    var sharedCount = Object.values(state.filePerms).filter(Boolean).length;
    var computeBadge = state.compute === "local"
      ? (state.localNode && state.localNode.online ? "My own PC (connected)" : "My own PC (not connected)")
      : "openAW cloud";

    return '<div class="oaw3-card">' +
      '<div class="oaw3-hd"><h2>' + esc(state.wsName) + '</h2><span class="oaw3-ws-tag">' + esc(state.wsTag) + '</span></div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:var(--paper);border:1px solid var(--line);font-size:12px">' +
        '<span><b style="color:var(--ink)">awcopilot</b> <span style="color:var(--muted)">· ' + esc(computeBadge) + '</span></span>' +
        '<a class="oaw3-btn" style="padding:3px 8px;font-size:11px" href="https://chromewebstore.google.com/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak" target="_blank" rel="noopener noreferrer">Chrome Ext ↗</a>' +
      '</div>' +
      appsHtml +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="oaw3-btn pri" data-3tab="Apps">+ Add an app</button>' +
        '<button type="button" class="oaw3-btn" data-3openspace="1">Open Full Space →</button>' +
      '</div>' +
    '</div>' +
    '<div class="oaw3-card"><div class="oaw3-hd"><b>' + tasksCardTitle + '</b><span style="font-size:11.5px;color:var(--muted)">' + tasksCardCount + '</span></div>' + tasksHtml + '</div>' +
    '<button type="button" class="oaw3-link" data-3tab="Studio"><div><b>AitherStudio</b><span>Unified Iris · Media &amp; Design + App Builder</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Files"><div><b>Files &amp; Permissions</b><span>' + sharedCount + ' shared with agents</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="People"><div><b>People &amp; Profile</b><span>LinkedIn import &amp; active agents</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Build"><div><b>Build &amp; MCP</b><span>Connect editors, CLI, or your own PC</span></div><span>→</span></button>';
  }

  function renderChatMessage(m, idx) {
    if (m.me) return '<div class="oaw3-me">' + esc(m.me) + '</div>';
    var h = '<div class="oaw3-bot">';
    if (m.agentSteps && m.agentSteps.length) {
      h += '<div class="oaw3-ans">';
      h += '<div class="oaw3-atrace-hd"><span>Autonomous Agent Run · ' + m.agentSteps.length + ' ' + (m.agentSteps.length === 1 ? 'Step' : 'Hops') + '</span>' +
           '<span class="oaw3-atrace-chain">' + esc(m.agentSteps.map(function (s) { return s.agent; }).join(" → ")) + '</span></div>';
      h += m.agentSteps.map(function (s) {
        return '<div class="oaw3-astep">' +
          '<div class="oaw3-astep-hd"><b>Step ' + s.hop + ' · ' + esc(s.agent) + '</b><span class="oaw3-astep-st">' + esc((s.runtime ? s.runtime + ' · ' : '') + s.status) + '</span></div>' +
          '<div class="oaw3-astep-body">' + formatAnswerHtml(s.output) + '</div>' +
        '</div>';
      }).join("");
      if (m.meta) h += '<div class="oaw3-ans-meta">' + esc(m.meta) + '</div>';
      if (!m.streaming && m.text && !m.sign && !m.pairPc) {
        h += '<div class="oaw3-msg-acts">' +
          '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '">Copy</button>' +
          '<button type="button" class="oaw3-msg-act" data-3regen="' + idx + '">Regenerate</button>' +
          '<button type="button" class="oaw3-msg-act" data-3toapp="' + idx + '">Build Live App</button>' +
        '</div>';
      }
      h += '</div>';
    } else if (m.wfpApp) {
      var wa = m.wfpApp;
      var previewUrl = wa.url + (wa.url.indexOf("?") === -1 ? "?t=" : "&t=") + (wa._ts || Date.now());
      h += '<div class="oaw3-suite-card" style="gap:10px">' +
        (m.hood ? renderHoodHtml(m.hood, false) : '') +
        '<div class="oaw3-hd"><b>Live App · ' + esc(wa.title || wa.script_name) + '</b>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<a class="oaw3-btn pri" style="padding:3px 9px;font-size:11.5px;text-decoration:none" href="' + esc(wa.url) + '" target="_blank" rel="noopener noreferrer">Open Fullscreen ↗</a>' +
            '<button type="button" class="oaw3-btn" style="padding:3px 9px;font-size:11.5px" data-3copyurl="' + esc(wa.url) + '">Copy Share Link</button>' +
            '<button type="button" class="oaw3-btn" style="padding:3px 9px;font-size:11.5px" data-3newapp="1">New App</button>' +
          '</div></div>' +
        '<iframe src="' + esc(previewUrl) + '" sandbox="allow-scripts allow-forms" style="width:100%;height:460px;border:1px solid var(--line);border-radius:10px;background:#07080B" title="' + esc(wa.title || "Live App") + '"></iframe>' +
        '<div style="font-size:12px;color:var(--muted)">Ask a follow-up in <b>Build App</b> mode to edit this live app in place — zero copy-paste.</div>' +
        (m.meta ? '<div class="oaw3-ans-meta">' + esc(m.meta) + '</div>' : '') +
      '</div>';
    } else if (m.suiteCard) {
      var sc = m.suiteCard;
      h += '<div class="oaw3-suite-card">';
      h += '<div class="oaw3-hd"><b>Core-6 · ' + esc(sc.label) + '</b><div style="display:flex;gap:6px"><button type="button" class="oaw3-btn pri" style="padding:3px 9px;font-size:11.5px" data-3opensuite="' + esc(sc.surface) + '">Open in Workspace</button></div></div>';
      if (sc.items && sc.items.length) {
        h += sc.items.map(function (it) {
          var promptVal = "Use this Core-6 " + sc.label + " item (" + it.title + (it.meta ? ": " + String(it.meta).slice(0, 120) : "") + ") and help me work on it.";
          return '<div class="oaw3-suite-row"><div><b>' + esc(it.title) + '</b>' + (it.meta ? '<span>' + esc(String(it.meta).slice(0, 140)) + '</span>' : '') + '</div>' +
            '<button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3say="' + esc(promptVal) + '">Use</button></div>';
        }).join("");
      } else {
        h += '<p style="margin:0;font-size:12px;color:var(--muted)">No items in ' + esc(sc.label) + ' for ' + esc(state.wsTag) + ' yet.</p>';
      }
      if (m.meta) h += '<div class="oaw3-ans-meta">' + esc(m.meta) + '</div>';
      if (!m.streaming && m.text && !m.sign && !m.pairPc) {
        h += '<div class="oaw3-msg-acts">' +
          '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '">Copy</button>' +
          '<button type="button" class="oaw3-msg-act" data-3regen="' + idx + '">Regenerate</button>' +
          '<button type="button" class="oaw3-msg-act" data-3toapp="' + idx + '">Build Live App</button>' +
        '</div>';
      }
      h += '</div>';
    } else if (m.text || m.streaming || m.hood) {
      h += '<div class="oaw3-ans">' +
        (m.hood ? renderHoodHtml(m.hood, Boolean(m.streaming)) : '') +
        '<div' + (m.streaming ? ' class="oaw3-streaming-body"' : '') + '>' +
          formatAnswerHtml(m.text || "") +
          (m.streaming ? '<span class="oaw3-stream-cur"></span>' : '') +
        '</div>';
      if (Array.isArray(m.sources) && m.sources.length) {
        h += '<div class="oaw3-srcs"><div class="oaw3-srcs-hd">Sources (' + m.sources.length + ')</div>' + m.sources.map(function (s, sIdx) {
          var u = s.url || s.href || "#";
          var title = cleanSnippetTextUi(s.title || s.name || u);
          var dom = formatDomain(u);
          var snip = cleanSnippetTextUi(s.snippet || s.description || "");
          var pBadge = providerBadgeHtml(s.provider);
          return '<a class="oaw3-src" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"><b>' + pBadge + (sIdx + 1) + '. ' + esc(title) + '</b><span>' + esc(dom ? (dom + (snip ? " — " + snip : "")) : (snip || u)) + '</span></a>';
        }).join("") + '</div>';
      }
      if (m.meta) h += '<div class="oaw3-ans-meta">' + esc(m.meta) + '</div>';
      if (!m.streaming && m.text && !m.sign && !m.pairPc) {
        h += '<div class="oaw3-msg-acts">' +
          '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '">Copy</button>' +
          '<button type="button" class="oaw3-msg-act" data-3regen="' + idx + '">Regenerate</button>' +
          '<button type="button" class="oaw3-msg-act" data-3toapp="' + idx + '">Build Live App</button>' +
        '</div>';
      }
      h += '</div>';
    }
    if (m.pairPc) {
      h += '<div class="oaw3-act oaw3-act-warn"><div class="oaw3-act-body"><b>Connect your PC first</b><span>' +
        esc(m.errText || "You selected My own PC, so nothing was sent to openAW cloud. Pair your local PC to run on your own hardware, or switch to openAW cloud.") +
        '</span></div><div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="oaw3-btn pri" data-3tab="Build">Pair your PC</button>' +
        '<button type="button" class="oaw3-btn" data-3usecloud="' + idx + '">Use openAW cloud</button>' +
        '</div></div>';
    }
    if (m.done) {
      h += '<div class="oaw3-act"><div class="oaw3-act-body"><b>' + esc(m.done.name) + '</b><span>' + (m.undone ? 'Removed from ' + esc(state.wsTag) : 'Added to ' + esc(state.wsTag)) + '</span></div>' +
        (m.undone ? '' : '<div style="display:flex;gap:6px"><button type="button" class="oaw3-btn" data-3undo="' + idx + '">Undo</button><button type="button" class="oaw3-btn pri" data-3tab="app:' + esc(m.done.slug) + '">Open</button></div>') +
      '</div>';
    }
    if (m.sign) {
      h += '<div class="oaw3-act"><div class="oaw3-act-body"><b>Create a free account to keep asking</b><span>' + (m.savedQ ? 'We saved your question ("' + esc(m.savedQ.slice(0, 60)) + '").' : 'Your workspace and threads stay synced.') + '</span></div><button type="button" class="oaw3-btn pri" data-3signup="1">Create free account</button></div>';
    }
    h += '</div>';
    return h;
  }

  function syncTabOverflowCue() {
    var wrap = document.getElementById("oaw3TlWrap");
    var tl = document.getElementById("oaw3Tl");
    var moreBtn = document.getElementById("oaw3TlMore");
    if (!wrap || !tl) return;
    var overflowPx = tl.scrollWidth - tl.clientWidth;
    var hasLeft = tl.scrollLeft > 4;
    var hasRight = overflowPx > 4 && (tl.scrollLeft < overflowPx - 4);
    wrap.classList.toggle("has-more-left", hasLeft);
    wrap.classList.toggle("has-more-right", hasRight);
    if (moreBtn) {
      if (overflowPx > 4 || state.tabs.length > 4) {
        var hiddenRight = 0;
        var tlRect = tl.getBoundingClientRect();
        var items = tl.querySelectorAll(".oaw3-tab");
        for (var i = 0; i < items.length; i++) {
          var r = items[i].getBoundingClientRect();
          if (r.right > tlRect.right + 4) hiddenRight++;
        }
        moreBtn.hidden = false;
        moreBtn.textContent = hiddenRight > 0 ? ("+" + hiddenRight + " ›") : (hasLeft ? "‹" : "›");
        moreBtn.setAttribute("aria-label", hiddenRight > 0 ? ("Scroll tabs (" + hiddenRight + " more)") : "Scroll tabs");
      } else {
        moreBtn.hidden = true;
      }
    }
  }

  function syncMenusOnly() {
    var acctPop = document.getElementById("oaw3AcctPop");
    var acctBtn = document.querySelector("[data-3acct]");
    if (acctPop) acctPop.hidden = !state.acctMenuOpen;
    if (acctBtn) acctBtn.setAttribute("aria-expanded", state.acctMenuOpen ? "true" : "false");
    var menuPop = document.getElementById("oaw3MenuPop");
    if (menuPop) menuPop.hidden = !state.menuOpen;
  }

  function ensureGlobalDock(desiredCopilotSrc) {
    ensureStyles();
    var dock = document.getElementById("oaw3GlobalDock");
    if (dock && document.getElementById("oaw3CopilotFrame")) return dock;
    var appEl = document.querySelector(".app") || document.body;
    if (!dock) {
      dock = document.createElement("aside");
      dock.id = "oaw3GlobalDock";
      dock.className = "oaw3-right oaw3-gdock";
      dock.setAttribute("aria-label", "awcopilot & Workspace side panel");
      dock.innerHTML =
        '<div class="oaw3-resizer" id="oaw3Resizer" title="Drag to resize panel"></div>' +
        '<div class="oaw3-tabs" id="oaw3TabsBar" role="tablist" aria-label="Side panel tabs">' +
          '<div class="oaw3-tl-wrap" id="oaw3TlWrap"><div class="oaw3-tl" id="oaw3Tl"></div></div>' +
          '<button type="button" class="oaw3-tl-more" id="oaw3TlMore" data-3scrolltabs="1" hidden aria-label="Scroll more tabs">›</button>' +
          '<div class="oaw3-menu">' +
            '<button type="button" class="oaw3-ib" data-3menu="1" aria-label="Open a tab">＋</button>' +
            '<div class="oaw3-pop" id="oaw3MenuPop" hidden>' +
              '<button type="button" data-3tab="Workspace">Workspace</button>' +
              '<button type="button" data-3tab="awcopilot">awcopilot</button>' +
              '<button type="button" data-3tab="Messenger">Messenger</button>' +
              '<button type="button" data-3tab="Apps">Apps &amp; Store</button>' +
              '<button type="button" data-3tab="Connectors">Connectors &amp; MCP</button>' +
              '<button type="button" data-3tab="Studio">AitherStudio</button>' +
              '<button type="button" data-3tab="Desktop">Living Desktop</button>' +
              '<button type="button" data-3tab="Files">Files &amp; Permissions</button>' +
              '<button type="button" data-3tab="People">People &amp; Profile</button>' +
              '<button type="button" data-3tab="Build">Build &amp; MCP</button>' +
            '</div>' +
          '</div>' +
          '<a class="oaw3-ib oaw3-hide-mob" id="oaw3Popout" href="' + esc(desiredCopilotSrc) + '" target="_blank" rel="noopener noreferrer" title="Pop out awcopilot">↗</a>' +
          '<button type="button" class="oaw3-ib oaw3-hide-mob" id="oaw3WideBtn" data-3wide="1" title="Expand full width" aria-label="Expand panel">⤢</button>' +
          '<button type="button" class="oaw3-ib" data-3hide="1" title="Hide side panel" aria-label="Hide side panel">◧</button>' +
        '</div>' +
        '<div class="oaw3-pane" id="oaw3PaneHost">' +
          '<div class="oaw3-ws-host" id="oaw3WsHost"></div>' +
          '<div class="oaw3-msgr-host" id="oaw3MsgrHost"></div>' +
          '<div class="oaw3-tab-content" id="oaw3TabContent" style="display:none"></div>' +
        '</div>' +
        '<button type="button" class="oaw3-msgr-bar" id="oaw3MsgrBar" data-3togglemsgr="1" aria-label="Toggle Workspace Messaging">' +
          '<span class="oaw3-msgr-bar-l"><span class="oaw3-msgr-dot"></span><span>Messaging</span></span>' +
          '<span class="oaw3-msgr-bar-r" id="oaw3MsgrBarState">Open ^</span>' +
        '</button>';
      appEl.appendChild(dock);
    }

    if (!document.getElementById("oaw3ReopenBtn")) {
      var rb = document.createElement("button");
      rb.id = "oaw3ReopenBtn";
      rb.type = "button";
      rb.className = "oaw3-reopen";
      rb.setAttribute("data-3show", "1");
      rb.setAttribute("aria-label", "Open awcopilot and Workspace side panel");
      rb.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:var(--accent);display:inline-block"></span><span>awcopilot · Workspace</span>';
      document.body.appendChild(rb);
      rb.addEventListener("click", function () {
        state.rightOpen = true;
        drawDock();
        syncGlobalAskBounds();
      });
    }

    var paneHost = dock.querySelector("#oaw3PaneHost");
    if (paneHost && !document.getElementById("oaw3CopilotFrame")) {
      var fr = document.createElement("iframe");
      fr.id = "oaw3CopilotFrame";
      fr.className = "oaw3-frame";
      fr.title = "awcopilot";
      fr.allow = "local-network-access; clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen";
      // Lazy-load awcopilot iframe only when the awcopilot tab is actually opened (prevents signed-out 401 on boot)
      fr.style.display = "none";
      state.copilotSrc = "";
      fr.addEventListener("load", function () {
        pushThemeToCopilot();
        setTimeout(pushThemeToCopilot, 400);
      });
      paneHost.appendChild(fr);
    }

    var tl = dock.querySelector("#oaw3Tl");
    if (tl && !tl._oaw3ScrollBound) {
      tl._oaw3ScrollBound = true;
      tl.addEventListener("scroll", syncTabOverflowCue, { passive: true });
    }
    bindGlobalHandlers(dock);
    return dock;
  }

  function ensureShell() {
    if (!state.container) return null;
    var root = state.container.querySelector("#oaw3Root");
    if (root) return root;

    state.container.innerHTML =
      '<div class="oaw3-root" id="oaw3Root">' +
        '<section class="oaw3-mid is-empty" id="oaw3Mid" aria-label="Chat and Search">' +
          '<div class="oaw3-bar" id="oaw3BarHost"></div>' +
          '<div class="oaw3-suite-bar" id="oaw3SuiteBar" hidden></div>' +
          '<aside class="oaw3-hist-drawer" id="oaw3HistDrawer" aria-label="Conversation history" hidden></aside>' +
          '<div class="oaw3-stage" id="oaw3Stage">' +
            '<div class="oaw3-flow" id="oaw3Flow"></div>' +
            '<div class="oaw3-ask" id="oaw3AskHost">' +
              '<div class="oaw3-att-bar" id="oaw3AttBar" hidden></div>' +
              '<form class="oaw3-box" id="oaw3Form" autocomplete="off">' +
                '<input id="oaw3FileIn" type="file" accept=".txt,.md,.json,.csv,.js,.ts,.py,.html,.css,.yaml,.yml,.log,.sql" multiple hidden>' +
                '<button type="button" class="oaw3-att-btn" id="oaw3AttBtn" data-3attach="1" title="Attach text/code/data file as context">+ File</button>' +
                '<textarea id="oaw3Q" rows="1" aria-label="Ask anything or search workspaces" placeholder="Ask anything, search workspaces, or search the web…"></textarea>' +
                '<button type="submit" class="oaw3-go" id="oaw3GoBtn">Send</button>' +
              '</form>' +
              '<div class="oaw3-foot" id="oaw3FootHost"></div>' +
              '<div id="oaw3EmptyBelow"></div>' +
            '</div>' +
          '</div>' +
        '</section>' +
      '</div>';
    return state.container.querySelector("#oaw3Root");
  }

  function drawDock() {
    ensureStyles();
    var ctx = state.ctx || {};
    var isEmbed = document.documentElement.classList.contains("oaw-embed-msgr");
    var signinEl = document.getElementById("signin");
    var signinOpen = Boolean(signinEl && !signinEl.hidden && signinEl.innerHTML.trim());
    if (!state.userPickedTab) {
      state.activeTab = "Workspace";
    }
    var desiredCopilotSrc = "https://studio.aitherium.com/copilot/sidepanel.html?host=openaw&space=" + encodeURIComponent(state.slug || "openaw");
    var dock = ensureGlobalDock(desiredCopilotSrc);
    if (!dock) return;

    try {
      document.documentElement.style.setProperty("--oaw3-rw", state.rightWidth + "px");
      document.body.classList.add("oaw3-dock-on");
      document.body.classList.toggle("oaw3-dock-closed", !state.rightOpen);
      document.body.classList.toggle("oaw3-dock-wide", Boolean(state.wide && state.rightOpen));
      document.body.classList.toggle("oaw3-dock-hidden", isEmbed || signinOpen);
      document.body.classList.toggle("oaw3-copilot-visible", Boolean(state.rightOpen && state.activeTab === "awcopilot" && !isEmbed && !signinOpen));
    } catch (_) {}

    var isCopilotTab = state.activeTab === "awcopilot";
    var isWorkspaceTab = state.activeTab === "Workspace";
    var isMessengerTab = state.activeTab === "Messenger";
    var isFrameTab = state.activeTab === "Studio" || state.activeTab === "Desktop";

    var tabsHtml = state.tabs.map(function (t) {
      var label = t.indexOf("app:") === 0 ? t.slice(4) : t;
      var on = t === state.activeTab;
      var pinned = t === "awcopilot" || t === "Workspace" || t === "Messenger";
      var dot = t === "awcopilot"
        ? '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--accent);margin-right:5px;vertical-align:middle"></span>'
        : t === "Messenger"
          ? '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:#34D399;margin-right:5px;vertical-align:middle"></span>'
          : '';
      return '<div class="oaw3-tab' + (on ? " on" : "") + '">' +
        '<button type="button" role="tab" aria-selected="' + (on ? "true" : "false") + '" data-3tab="' + esc(t) + '"' + (on ? ' aria-current="true"' : '') + '>' + dot + esc(label) + '</button>' +
        (pinned ? '' : '<button type="button" class="oaw3-x" data-3close="' + esc(t) + '" aria-label="Close ' + esc(label) + '">✕</button>') +
      '</div>';
    }).join("");

    var tl = dock.querySelector("#oaw3Tl");
    if (tl) {
      tl.innerHTML = tabsHtml;
      requestAnimationFrame(function () {
        syncTabOverflowCue();
        var activeBtn = tl.querySelector('.oaw3-tab.on');
        if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
          try { activeBtn.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" }); } catch (_) {}
        }
      });
    }
    var popout = dock.querySelector("#oaw3Popout");
    if (popout) popout.href = desiredCopilotSrc;
    var wideBtn = dock.querySelector("#oaw3WideBtn");
    if (wideBtn) {
      wideBtn.textContent = state.wide ? "⤡" : "⤢";
      wideBtn.title = state.wide ? "Split view" : "Expand full width";
    }
    var msgrBar = dock.querySelector("#oaw3MsgrBar");
    var msgrBarState = dock.querySelector("#oaw3MsgrBarState");
    if (msgrBar) msgrBar.classList.toggle("on", isMessengerTab);
    if (msgrBarState) msgrBarState.textContent = isMessengerTab ? "Back to Workspace v" : "Open ^";
    syncMenusOnly();

    var existingCopilotFrame = document.getElementById("oaw3CopilotFrame");
    var wsHost = dock.querySelector("#oaw3WsHost");
    var msgrHost = dock.querySelector("#oaw3MsgrHost");
    var tabContent = dock.querySelector("#oaw3TabContent");
    if (existingCopilotFrame) {
      if (isCopilotTab && state.copilotSrc !== desiredCopilotSrc) {
        existingCopilotFrame.src = desiredCopilotSrc;
        state.copilotSrc = desiredCopilotSrc;
      }
      existingCopilotFrame.style.display = isCopilotTab ? "block" : "none";
      if (isCopilotTab) pushThemeToCopilot();
    }
    var wsMountedOk = false;
    if (wsHost) {
      // Mount full Workstation inside Workspace tab for signed-in users; signed-out visitors get the crisp 3-step Starter card
      if (isWorkspaceTab && ctx.signedIn) {
        wsHost.style.display = "flex";
        var mountKey = state.slug + ":" + (ctx.signedIn ? "in" : "out");
        if (state.mountedWsSlug !== mountKey || !wsHost.childElementCount) {
          wsHost.innerHTML = "";
          if (typeof ctx.mountWorkstation === "function") {
            wsMountedOk = Boolean(ctx.mountWorkstation(wsHost, state.slug, state.wsName));
          } else if (window.OpenAWDesktopOS && typeof window.OpenAWDesktopOS.mount === "function") {
            window.OpenAWDesktopOS.mount(wsHost, state.slug, {
              projectName: state.wsName,
              initialApp: "workstation",
              initialMode: "company",
              embedded: true,
              signedIn: Boolean(ctx.signedIn)
            });
            wsMountedOk = true;
          }
          if (wsMountedOk) state.mountedWsSlug = mountKey;
        } else {
          wsMountedOk = true;
        }
        if (!wsMountedOk) wsHost.style.display = "none";
      } else {
        wsHost.style.display = "none";
      }
    }
    var msgrMountedOk = false;
    if (msgrHost) {
      if (isMessengerTab) {
        msgrHost.style.display = "flex";
        var peerParam = state.pendingMsgrPeer || "";
        var msgrKey = state.slug + ":" + (ctx.signedIn ? "in" : "out") + ":" + peerParam;
        if (state.mountedMsgrKey !== msgrKey || !msgrHost.childElementCount) {
          msgrHost.innerHTML = "";
          if (window.OpenAWSocial && typeof window.OpenAWSocial.mountMessengerView === "function") {
            try {
              window.OpenAWSocial.mountMessengerView(msgrHost, {
                projectSlug: state.slug,
                projectName: state.wsName,
                peerLogin: peerParam || undefined,
                compact: true
              });
              state.mountedMsgrKey = msgrKey;
              state.pendingMsgrPeer = "";
              msgrMountedOk = true;
            } catch (_) {}
          }
        } else {
          msgrMountedOk = true;
        }
        if (!msgrMountedOk) msgrHost.style.display = "none";
      } else {
        msgrHost.style.display = "none";
      }
    }
    if (tabContent) {
      tabContent.className = "oaw3-tab-content" + (isFrameTab ? " is-frame" : "");
      if (isCopilotTab || (isWorkspaceTab && wsMountedOk) || (isMessengerTab && msgrMountedOk)) {
        tabContent.style.display = "none";
      } else {
        tabContent.innerHTML = renderRightPane();
        tabContent.style.display = "flex";
      }
    }
    syncGlobalAskBounds();
    postWorkspaceContextToAitherChat();
  }

  function draw() {
    drawDock();
    if (!state.container || !document.body.contains(state.container)) return;
    ensureStyles();
    var ctx = state.ctx || {};
    var rem = ctx.signedIn ? null : Math.max(0, GUEST_LIMIT - guestUsed());
    try { document.body.classList.add("oaw3-active"); } catch (_) {}

    var root = ensureShell();
    if (!root) return;

    var guestLineHtml = rem === null
      ? ' Free to start · '
      : (rem === 0
        ? ' <button type="button" class="oaw3-cta-link" data-3signup="1">Create a free account to keep asking</button> · '
        : (' ' + rem + ' free ' + (rem === 1 ? 'question' : 'questions') + ' without signing up · '));

    var footRemHtml = rem === null
      ? ''
      : (rem === 0
        ? '<button type="button" class="oaw3-cta-link oaw3-hide-mob" data-3signup="1">Create a free account to keep asking</button>'
        : '<span class="oaw3-hide-mob">' + rem + ' free left</span>');

    var isEmpty = state.chat.length === 0;
    var midEl = root.querySelector("#oaw3Mid");
    if (midEl) midEl.classList.toggle("is-empty", isEmpty);

    var loadingHtml = state.loading
      ? '<div class="oaw3-bot"><div class="oaw3-ans">' +
          renderHoodHtml(state.liveTrace || {
            live: true,
            defaultOpen: true,
            startedAt: Date.now(),
            headline: state.mode === "research" ? "Deep Research · multi-source synthesis" : state.mode === "agent" ? "Workspace A2A Twins · executing" : "AitherSearch + Sovereign GPU",
            lanes: [{ lane: "active", label: "Sovereign Pipeline", status: "running", summary: "Running live query..." }]
          }, true) +
        '</div></div>'
      : '';
    var flowHtml = !isEmpty
      ? '<div class="oaw3-col">' + state.chat.map(renderChatMessage).join("") + loadingHtml + '</div>'
      : '<div class="oaw3-hello"><h1>What are you working on?</h1></div>';

    var emptyBelow = root.querySelector("#oaw3EmptyBelow");
    if (emptyBelow) {
      emptyBelow.innerHTML = isEmpty
        ? '<div class="oaw3-empty-chips">' +
            '<button type="button" class="oaw3-chip" data-3say="Research open-source local AI agents in 2026">Research a topic</button>' +
            '<button type="button" class="oaw3-chip" data-3build="">Build a live app</button>' +
            '<button type="button" class="oaw3-chip" data-3tab="Apps">Find an app</button>' +
            '<button type="button" class="oaw3-chip" data-3say="Draft a short launch announcement for my project">Draft a post</button>' +
          '</div>' +
          '<p class="oaw3-empty-sub">Run on our cloud or your own PC.' + guestLineHtml + 'Free and open-source.</p>'
        : '';
    }

    var histDrawer = root.querySelector("#oaw3HistDrawer");
    if (histDrawer) {
      histDrawer.hidden = !state.historyOpen;
      if (state.historyOpen) {
        var qFilter = String(state.historySearch || "").trim().toLowerCase();
        var filteredThreads = state.threads.filter(function (t) {
          return !qFilter || String(t.title || "").toLowerCase().indexOf(qFilter) !== -1;
        });
        histDrawer.innerHTML =
          '<div class="oaw3-hist-hd">' +
            '<input type="search" id="oaw3HistSearch" value="' + esc(state.historySearch) + '" placeholder="Search conversations…" aria-label="Search conversations">' +
            '<button type="button" class="oaw3-btn pri" style="padding:4px 8px;font-size:11.5px" data-3newchat="1">+ New</button>' +
            '<button type="button" class="oaw3-ib" style="height:28px;padding:0 6px" data-3hist="1" aria-label="Close history">✕</button>' +
          '</div>' +
          '<div class="oaw3-hist-list">' +
            (filteredThreads.length
              ? filteredThreads.map(function (t) {
                  var active = t.id === state.activeThreadId;
                  return '<div class="oaw3-hist-row' + (active ? " on" : "") + '">' +
                    '<button type="button" class="oaw3-hist-title" style="border:0;background:transparent;color:inherit;text-align:left;cursor:pointer;padding:0;font:inherit" data-3thread="' + esc(t.id) + '">' + esc(t.title || "Untitled chat") + '</button>' +
                    '<button type="button" class="oaw3-hist-act" data-3renthread="' + esc(t.id) + '" title="Rename" aria-label="Rename conversation">✎</button>' +
                    '<button type="button" class="oaw3-hist-act" data-3delthread="' + esc(t.id) + '" title="Delete" aria-label="Delete conversation">✕</button>' +
                  '</div>';
                }).join("")
              : '<p style="margin:12px 8px;font-size:12px;color:var(--muted)">No saved conversations yet. Send a message and it will stay saved here.</p>') +
          '</div>';
      }
    }

    var pcOptionLabel = state.localNode && state.localNode.online
      ? ("My own PC (" + (state.localNode.count > 1 ? (state.localNode.count + " PCs online") : state.localNode.name) + ")")
      : "My own PC";

    var userLogin = String(ctx.login || "").trim();
    var userInitial = (userLogin || "U").slice(0, 1).toUpperCase();
    var acctControlsHtml = ctx.signedIn
      ? '<button type="button" class="oaw3-ib" data-act="theme" title="Appearance: Surface &amp; Accent" aria-label="Appearance: Surface and Accent">◐</button>' +
        '<div class="oaw3-acct">' +
          '<button type="button" class="oaw3-acct-btn" data-3acct="1" aria-expanded="' + (state.acctMenuOpen ? "true" : "false") + '" title="Account, profile &amp; settings">' +
            '<span class="oaw3-acct-av" aria-hidden="true">' + esc(userInitial) + '</span>' +
            '<span>@' + esc(userLogin || "account") + '</span>' +
            '<span aria-hidden="true" style="opacity:.65">▾</span>' +
          '</button>' +
          '<div class="oaw3-acct-pop" id="oaw3AcctPop"' + (state.acctMenuOpen ? '' : ' hidden') + '>' +
            '<div class="oaw3-acct-head">Signed in as @' + esc(userLogin || "account") + '</div>' +
            '<button type="button" data-act="viewprofile" data-login="' + esc(userLogin) + '" data-3closeacct="1"><span>My Profile</span><span>↗</span></button>' +
            '<button type="button" data-act="account" data-3closeacct="1"><span>Account &amp; Settings</span><span>⚙</span></button>' +
            '<button type="button" data-act="openmyos" data-tab="lockbox" data-3closeacct="1"><span>Lockbox &amp; Tokens</span><span>↗</span></button>' +
            '<button type="button" data-act="theme" data-3closeacct="1"><span>Appearance (Surface &amp; Accent)</span><span>◐</span></button>' +
            '<div class="oaw3-acct-div"></div>' +
            '<button type="button" data-act="signout" data-3closeacct="1" style="color:var(--warn,#f87171)"><span>Sign out</span><span>⎋</span></button>' +
          '</div>' +
        '</div>'
      : '<button type="button" class="oaw3-ib" data-act="theme" title="Appearance: Surface &amp; Accent" aria-label="Appearance: Surface and Accent">◐</button>' +
        '<button type="button" class="oaw3-btn" data-act="signin">Sign in</button>' +
        '<button type="button" class="oaw3-btn pri" data-act="signup" aria-label="Create account"><span class="oaw3-signup-long">Create account</span><span class="oaw3-signup-short">Sign up</span></button>';

    var barHost = root.querySelector("#oaw3BarHost");
    if (barHost) {
      barHost.innerHTML =
        '<button type="button" class="ibtn only-m" data-act="drawer" aria-label="Open navigation">☰</button>' +
        '<button type="button" class="oaw3-ib" data-3hist="1" title="Conversation history" aria-label="Conversation history">◷' + (state.threads.length ? ' <span class="oaw3-hide-mob">' + state.threads.length + '</span>' : '') + '</button>' +
        (state.chat.length ? '<button type="button" class="oaw3-ib" data-3newchat="1" title="New conversation" aria-label="New conversation">＋ <span class="oaw3-hide-mob">New</span></button>' : '') +
        '<span class="oaw3-ws-title">' + esc(state.wsName) + '</span>' +
        '<span class="oaw3-ws-tag">' + esc(state.wsTag) + '</span>' +
        (ctx.signedIn ? '<button type="button" class="oaw3-ib' + (state.suiteBarOpen ? ' on' : '') + '" data-3togglesuite="1" title="Core-6 Suite tools (AitherOne, Strata, Nexus, Lockbox, Relay, ArtCraft)">Core 6</button>' : '') +
        '<span style="margin-left:auto"></span>' +
        acctControlsHtml +
        (!state.rightOpen ? '<button type="button" class="oaw3-ib" data-3show="1" aria-label="Show awcopilot panel">◧ <span class="oaw3-show-lbl">Workspace</span></button>' : '');
    }

    var suiteBar = root.querySelector("#oaw3SuiteBar");
    if (suiteBar) {
      var showSuite = Boolean(ctx.signedIn && state.suiteBarOpen);
      suiteBar.hidden = !showSuite;
      if (showSuite) {
        suiteBar.innerHTML =
          '<span class="oaw3-suite-lbl">Core 6</span>' +
          '<button type="button" class="oaw3-suite-chip' + (state.activeSuiteSurface === "aitherone" ? " on" : "") + '" data-3suite="aitherone">AitherOne</button>' +
          '<button type="button" class="oaw3-suite-chip' + (state.activeSuiteSurface === "strata" ? " on" : "") + '" data-3suite="strata">Strata</button>' +
          '<button type="button" class="oaw3-suite-chip' + (state.activeSuiteSurface === "nexus" ? " on" : "") + '" data-3suite="nexus">Nexus</button>' +
          '<button type="button" class="oaw3-suite-chip' + (state.activeSuiteSurface === "lockbox" ? " on" : "") + '" data-3suite="lockbox">Lockbox</button>' +
          '<button type="button" class="oaw3-suite-chip' + (state.activeSuiteSurface === "relay" ? " on" : "") + '" data-3suite="relay">Relay</button>' +
          '<button type="button" class="oaw3-suite-chip' + (state.activeSuiteSurface === "artcraft" ? " on" : "") + '" data-3suite="artcraft">ArtCraft</button>';
      }
    }

    var attBar = root.querySelector("#oaw3AttBar");
    if (attBar) {
      var hasAtt = Boolean(state.attachments && state.attachments.length);
      attBar.hidden = !hasAtt;
      if (hasAtt) {
        attBar.innerHTML = state.attachments.map(function (a, ai) {
          return '<span class="oaw3-att-pill"><span>' + esc(a.name) + ' (' + Math.max(1, Math.round(a.content.length / 1024)) + 'KB)</span><button type="button" data-3rmatt="' + ai + '" aria-label="Remove attachment">×</button></span>';
        }).join("");
      }
    }

    var fl = root.querySelector("#oaw3Flow");
    if (fl) {
      fl.innerHTML = flowHtml;
      if (state.chat.length) fl.scrollTop = fl.scrollHeight;
    }

    var qInp = root.querySelector("#oaw3Q");
    if (qInp) {
      qInp.placeholder = state.mode === "research"
        ? "Deep Research with cited sources…"
        : state.mode === "agent"
          ? "Agent Mode — give an autonomous task to your Workspace Twins (A2A)…"
          : state.mode === "build"
            ? (state.activeWfpApp ? ("Describe a change to " + state.activeWfpApp.title + "…") : "Describe any interactive app, lesson, or calculator to build & deploy live…")
            : "Ask anything, search workspaces, or search the web…";
    }
    var goBtn = root.querySelector("#oaw3GoBtn");
    if (goBtn) {
      if (state.streamAbort) {
        goBtn.type = "button";
        goBtn.className = "oaw3-stop";
        goBtn.setAttribute("data-3stop", "1");
        goBtn.textContent = "Stop";
      } else {
        goBtn.type = "submit";
        goBtn.className = "oaw3-go";
        goBtn.removeAttribute("data-3stop");
        goBtn.textContent = state.mode === "research" ? "Research" : state.mode === "agent" ? "Run Agent" : state.mode === "build" ? "Build & Deploy" : state.mode === "swarm" ? "Run Swarm" : "Send";
      }
    }

    var footHost = root.querySelector("#oaw3FootHost");
    if (footHost) {
      var modelOpts = state.chatModels.length
        ? state.chatModels
        : [
            { id: "aither-auto", label: "Aither Auto (Local)" },
            { id: "aitherzeal-35b", label: "AitherZeal 35B" },
            { id: "superintelligence-1", label: "Superintelligence 1" },
            { id: "aitherapex", label: "AitherApex 284B" }
          ];
      var optSummary = (ctx.signedIn && state.chatPersona && state.chatPersona !== "aither")
        ? (state.chatPersona.charAt(0).toUpperCase() + state.chatPersona.slice(1) + " · Options")
        : (state.compute === "local" ? "My PC · Options" : "Options");
      var optPopover =
        '<div class="oaw3-opt-pop" id="oaw3OptPop"' + (state.optionsOpen ? '' : ' hidden') + '>' +
          (ctx.signedIn
            ? '<div class="oaw3-opt-row"><label for="oaw3ChatPersona">Spirit</label>' +
                '<select class="oaw3-sel" id="oaw3ChatPersona" aria-label="Spirit persona">' +
                  '<option value="aither"' + (state.chatPersona === "aither" ? " selected" : "") + '>Aither</option>' +
                  '<option value="lyra"' + (state.chatPersona === "lyra" ? " selected" : "") + '>Lyra</option>' +
                  '<option value="demiurge"' + (state.chatPersona === "demiurge" ? " selected" : "") + '>Demiurge</option>' +
                  '<option value="atlas"' + (state.chatPersona === "atlas" ? " selected" : "") + '>Atlas</option>' +
                  '<option value="iris"' + (state.chatPersona === "iris" ? " selected" : "") + '>Iris</option>' +
                  '<option value="aeon"' + (state.chatPersona === "aeon" ? " selected" : "") + '>Aeon</option>' +
                '</select></div>' +
              '<div class="oaw3-opt-row"><label for="oaw3ChatModel">Model</label>' +
                '<select class="oaw3-sel" id="oaw3ChatModel" aria-label="Chat model">' +
                  modelOpts.map(function (mo) {
                    return '<option value="' + esc(mo.id) + '"' + (state.chatModel === mo.id ? " selected" : "") + '>' + esc(mo.label) + '</option>';
                  }).join("") +
                '</select></div>'
            : '') +
          '<div class="oaw3-opt-row"><label for="oaw3Compute">Runs on</label>' +
            '<select class="oaw3-sel" id="oaw3Compute" aria-label="Where answers run">' +
              '<option value="cloud"' + (state.compute !== "local" ? " selected" : "") + '>openAW cloud</option>' +
              '<option value="local"' + (state.compute === "local" ? " selected" : "") + '>' + esc(pcOptionLabel) + '</option>' +
            '</select></div>' +
          '<div class="oaw3-opt-pills">' +
            (ctx.signedIn
              ? '<button type="button" class="oaw3-depth' + (state.useRag !== "off" && state.useRag !== false ? " on" : "") + '" data-3rag="1" title="Auto-engages Neurons / Nexus RAG when relevant (click to cycle Auto / On / Off)">' + esc(flagLabel("Neurons", state.useRag)) + '</button>' +
                '<button type="button" class="oaw3-depth' + (state.useMicrosec !== "off" && state.useMicrosec !== false ? " on" : "") + '" data-3microsec="1" title="Auto-engages MicroSec STIX 2.1 on security/geopolitical queries (click to cycle Auto / On / Off)">' + esc(flagLabel("MicroSec", state.useMicrosec)) + '</button>' +
                '<button type="button" class="oaw3-depth' + (state.useShadowbroker !== "off" && state.useShadowbroker !== false ? " on" : "") + '" data-3sb="1" title="Auto-engages ShadowBroker AitherNet OSINT on region/conflict/flight/vessel queries (click to cycle Auto / On / Off)">' + esc(flagLabel("ShadowBroker", state.useShadowbroker)) + '</button>' +
                '<button type="button" class="oaw3-depth' + (state.useSense ? " on" : "") + '" data-3sense="1">Sense</button>'
              : '') +
            '<button type="button" class="oaw3-depth' + (state.activeTab === "Connectors" && state.rightOpen ? " on" : "") + '" data-3tab="Connectors">Connectors</button>' +
          '</div>' +
        '</div>';
      footHost.innerHTML =
        '<div class="oaw3-modes">' +
          '<button type="button" class="oaw3-mode' + (state.mode !== "research" && state.mode !== "agent" && state.mode !== "build" && state.mode !== "swarm" ? " on" : "") + '" aria-pressed="' + (state.mode !== "research" && state.mode !== "agent" && state.mode !== "build" && state.mode !== "swarm" ? "true" : "false") + '" data-3mode="ask">Ask</button>' +
          '<button type="button" class="oaw3-mode' + (state.mode === "swarm" ? " on" : "") + '" aria-pressed="' + (state.mode === "swarm" ? "true" : "false") + '" data-3mode="swarm">Swarm</button>' +
          '<button type="button" class="oaw3-mode' + (state.mode === "build" ? " on" : "") + '" aria-pressed="' + (state.mode === "build" ? "true" : "false") + '" data-3mode="build">Build App</button>' +
          '<button type="button" class="oaw3-mode' + (state.mode === "agent" ? " on" : "") + '" aria-pressed="' + (state.mode === "agent" ? "true" : "false") + '" data-3mode="agent">Agent</button>' +
          '<button type="button" class="oaw3-mode' + (state.mode === "research" ? " on" : "") + '" aria-pressed="' + (state.mode === "research" ? "true" : "false") + '" data-3mode="research">Research</button>' +
          (state.mode === "research"
            ? '<button type="button" class="oaw3-depth' + (state.depth !== "standard" ? " on" : "") + '" aria-pressed="' + (state.depth !== "standard" ? "true" : "false") + '" data-3depth="quick">Quick</button>' +
              '<button type="button" class="oaw3-depth' + (state.depth === "standard" ? " on" : "") + '" aria-pressed="' + (state.depth === "standard" ? "true" : "false") + '" data-3depth="standard">Standard</button>'
            : '') +
        '</div>' +
        '<div class="oaw3-opt-wrap">' +
          footRemHtml +
          '<button type="button" class="oaw3-depth' + (state.optionsOpen ? " on" : "") + '" data-3opts="1" aria-expanded="' + (state.optionsOpen ? "true" : "false") + '">' + esc(optSummary) + ' ▾</button>' +
          optPopover +
        '</div>';
    }
    syncMenusOnly();
  }

  var _globalBound = false;
  function bindGlobalHandlers(dockEl) {
    if (dockEl && !dockEl._oaw3DockBound) {
      dockEl._oaw3DockBound = true;
      dockEl.addEventListener("mousedown", function (e) {
        if (!e.target || e.target.id !== "oaw3Resizer") return;
        e.preventDefault();
        document.body.classList.add("oaw3-dock-dragging");
        var onMove = function (ev) {
          var maxW = Math.max(460, Math.floor(window.innerWidth * 0.92));
          var nextW = Math.max(320, Math.min(maxW, Math.round(window.innerWidth - ev.clientX)));
          state.wide = false;
          state.rightWidth = nextW;
          document.documentElement.style.setProperty("--oaw3-rw", nextW + "px");
          document.body.classList.remove("oaw3-dock-wide");
          syncGlobalAskBounds();
        };
        var onUp = function () {
          document.body.classList.remove("oaw3-dock-dragging");
          try { localStorage.setItem("openaw.3pane_rw", String(state.rightWidth)); } catch (_) {}
          syncGlobalAskBounds();
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
      dockEl.addEventListener("change", function (e) {
        var t = e.target;
        if (t && t.hasAttribute("data-3file")) {
          state.filePerms[t.getAttribute("data-3file")] = Boolean(t.checked);
          drawDock();
        }
      });
      dockEl.addEventListener("click", handleActionClick);
    }
    if (_globalBound) return;
    _globalBound = true;
    window.addEventListener("resize", function () { syncTabOverflowCue(); syncGlobalAskBounds(); }, { passive: true });

    if (typeof MutationObserver !== "undefined") {
      try {
        var mo = new MutationObserver(function () { pushThemeToCopilot(); });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-surface", "data-accent", "data-scheme", "class", "style"] });
      } catch (_) {}
    }

    window.addEventListener("message", function (ev) {
      var d = ev.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "awcopilot:ready") {
        pushThemeToCopilot();
      } else if (d.type === "awcopilot:open-login" && typeof d.url === "string" && /^https:\/\/[a-z0-9.-]+\.aitherium\.com\//i.test(d.url)) {
        window.open(d.url, "awcopilot_sso", "width=520,height=680,popup=1");
      } else if (d.type === "aitherchat:ready") {
        postWorkspaceContextToAitherChat();
      } else if (d.type === "openaw:open-suite" && /^https:\/\/([a-z0-9-]+\.)?aitherium\.com$/i.test(ev.origin || "")) {
        focusSuiteInDock(d.app || "", d.itemId || "");
      } else if (d.type === "awcopilot:sso-token" && typeof d.token === "string" && d.token.trim() && /^https:\/\/[a-z0-9.-]+\.aitherium\.com$/i.test(ev.origin || "")) {
        var frSso = document.getElementById("oaw3CopilotFrame");
        if (frSso && frSso.contentWindow) {
          try { frSso.contentWindow.postMessage({ type: "awcopilot:sso-token", token: d.token.trim() }, "https://studio.aitherium.com"); } catch (_) {}
        }
      }
    });

    window.addEventListener("keydown", function (e) {
      if ((e.altKey || e.metaKey) && e.code === "Space") {
        e.preventDefault();
        state.userPickedTab = true;
        if (!state.rightOpen || state.activeTab !== "awcopilot") { state.rightOpen = true; state.activeTab = "awcopilot"; draw(); }
        var fr = document.getElementById("oaw3CopilotFrame");
        if (fr && fr.contentWindow) {
          var ctx = state.ctx || {};
          try {
            fr.contentWindow.postMessage({
              type: "openaw:toggle-radial",
              context: {
                signedIn: Boolean(ctx.signedIn),
                pcConnected: Boolean(state.localNode && state.localNode.online),
                workspace: state.slug,
                workspaceName: state.wsName,
                os: (navigator.platform || navigator.userAgent || "").toLowerCase()
              }
            }, "https://studio.aitherium.com");
          } catch (_) {}
        }
      }
    }, true);

    document.addEventListener("click", function (e) {
      if (!state.acctMenuOpen && !state.menuOpen) return;
      var t = e.target;
      var changed = false;
      if (state.acctMenuOpen) {
        var hitAcctTrigger = t && t.closest && t.closest("[data-3acct]");
        var hitAcctClose = t && t.closest && t.closest("[data-3closeacct]");
        var insideAcct = t && t.closest && t.closest(".oaw3-acct");
        if (hitAcctClose || (!insideAcct && !hitAcctTrigger)) {
          state.acctMenuOpen = false;
          changed = true;
        }
      }
      if (state.menuOpen) {
        var hitMenuTrigger = t && t.closest && t.closest("[data-3menu]");
        var hitMenuTab = t && t.closest && t.closest("#oaw3MenuPop [data-3tab]");
        var insideMenu = t && t.closest && t.closest(".oaw3-menu");
        if (hitMenuTab || (!insideMenu && !hitMenuTrigger)) {
          state.menuOpen = false;
          changed = true;
        }
      }
      if (changed) syncMenusOnly();
    }, true);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (state.acctMenuOpen || state.menuOpen) {
          state.acctMenuOpen = false;
          state.menuOpen = false;
          syncMenusOnly();
        }
        var si = document.getElementById("signin");
        if (si && !si.hidden) {
          var closeBtn = si.querySelector('[data-act="browse"]');
          if (closeBtn) closeBtn.click();
        }
      }
    }, true);

    window.addEventListener("blur", function () {
      if (state.acctMenuOpen || state.menuOpen) {
        state.acctMenuOpen = false;
        state.menuOpen = false;
        syncMenusOnly();
      }
    });
  }

  function handleActionClick(e) {
    var btn = e.target.closest("button");
    if (!btn) {
      if (state.menuOpen || state.acctMenuOpen) { state.menuOpen = false; state.acctMenuOpen = false; syncMenusOnly(); }
      return;
    }
    var ctx = state.ctx || {};
    if (btn.hasAttribute("data-3acct")) {
      e.stopPropagation();
      state.acctMenuOpen = !state.acctMenuOpen;
      state.menuOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3closeacct")) {
      state.acctMenuOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3menu")) {
      e.stopPropagation();
      state.menuOpen = !state.menuOpen;
      state.acctMenuOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3scrolltabs")) {
      var tl = document.getElementById("oaw3Tl");
      if (tl) {
        var maxScroll = tl.scrollWidth - tl.clientWidth;
        if (tl.scrollLeft >= maxScroll - 6) tl.scrollTo({ left: 0, behavior: "smooth" });
        else tl.scrollBy({ left: 140, behavior: "smooth" });
      }
    } else if (btn.hasAttribute("data-3reprobe")) {
      var origTxt = btn.textContent;
      btn.textContent = "Checking PC…";
      btn.disabled = true;
      probeConnectedLocalNode().then(function (node) {
        btn.disabled = false;
        btn.textContent = node && node.online ? ("Connected: " + node.name) : "No PC found — pair first";
        setTimeout(function () { if (document.body.contains(btn)) btn.textContent = origTxt; }, 2600);
        draw();
      });
    } else if (btn.hasAttribute("data-3usecloud")) {
      var cIdx = parseInt(btn.getAttribute("data-3usecloud"), 10);
      state.compute = "cloud";
      try { localStorage.setItem("openaw.compute", "cloud"); } catch (_) {}
      var saved = (state.chat[cIdx] && state.chat[cIdx].savedQ) || "";
      draw();
      if (saved) submitQuestion(saved);
    } else if (btn.hasAttribute("data-3togglesuite")) {
      state.suiteBarOpen = !state.suiteBarOpen;
      draw();
    } else if (btn.hasAttribute("data-3suite")) {
      runCore6SuiteAction(btn.getAttribute("data-3suite"));
    } else if (btn.hasAttribute("data-3attach")) {
      var fin = document.getElementById("oaw3FileIn");
      if (fin) fin.click();
    } else if (btn.hasAttribute("data-3rmatt")) {
      var aIdx = parseInt(btn.getAttribute("data-3rmatt"), 10);
      if (!isNaN(aIdx)) { state.attachments.splice(aIdx, 1); draw(); }
    } else if (btn.hasAttribute("data-3copycode")) {
      var pre = btn.closest("pre");
      var codeEl = pre && pre.querySelector("code");
      if (codeEl && navigator.clipboard) {
        navigator.clipboard.writeText(codeEl.textContent || "").then(function () {
          btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = "Copy"; }, 1400);
        }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3copymsg")) {
      var mIdx = parseInt(btn.getAttribute("data-3copymsg"), 10);
      var msgObj = state.chat[mIdx];
      if (msgObj && msgObj.text && navigator.clipboard) {
        navigator.clipboard.writeText(msgObj.text).then(function () {
          btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = "Copy"; }, 1400);
        }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3regen")) {
      var rIdx = parseInt(btn.getAttribute("data-3regen"), 10);
      var prevQ = "";
      for (var ri = rIdx - 1; ri >= 0; ri--) {
        if (state.chat[ri] && state.chat[ri].me) { prevQ = state.chat[ri].me; break; }
      }
      if (prevQ) {
        state.chat = state.chat.slice(0, rIdx);
        submitQuestion(prevQ);
      }
    } else if (btn.hasAttribute("data-3toapp")) {
      var tIdx = parseInt(btn.getAttribute("data-3toapp"), 10);
      var tObj = state.chat[tIdx];
      if (tObj && tObj.text) {
        state.mode = "build";
        state.activeWfpApp = null;
        submitQuestion("Turn this into a live interactive web app: " + tObj.text.slice(0, 1200));
      }
    } else if (btn.hasAttribute("data-3opensuite")) {
      focusSuiteInDock(btn.getAttribute("data-3opensuite"), "");
    } else if (btn.hasAttribute("data-3togglemsgr")) {
      state.userPickedTab = true;
      if (state.activeTab === "Messenger") {
        openTab(state.prevTabBeforeMsgr || "Workspace");
      } else {
        state.prevTabBeforeMsgr = state.activeTab || "Workspace";
        openTab("Messenger");
      }
    } else if (btn.hasAttribute("data-3stop")) {
      if (state.streamAbort) { try { state.streamAbort.abort(); } catch (_) {} }
    } else if (btn.hasAttribute("data-3opts")) {
      state.optionsOpen = !state.optionsOpen;
      draw();
    } else if (btn.hasAttribute("data-3rag")) {
      state.useRag = cycleAutoFlag(state.useRag);
      draw();
    } else if (btn.hasAttribute("data-3sense")) {
      state.useSense = !state.useSense;
      draw();
    } else if (btn.hasAttribute("data-3microsec")) {
      state.useMicrosec = cycleAutoFlag(state.useMicrosec);
      draw();
    } else if (btn.hasAttribute("data-3sb")) {
      state.useShadowbroker = cycleAutoFlag(state.useShadowbroker);
      draw();
    } else if (btn.hasAttribute("data-3newapp")) {
      state.activeWfpApp = null;
      draw();
      var qNewApp = root.querySelector("#oaw3Q");
      if (qNewApp) qNewApp.focus();
    } else if (btn.hasAttribute("data-3hist")) {
      state.historyOpen = !state.historyOpen;
      if (state.historyOpen) loadChatThreads().then(draw);
      else draw();
    } else if (btn.hasAttribute("data-3newchat")) {
      state.activeThreadId = "";
      state.chat = [];
      state.historyOpen = false;
      draw();
      var qNew = document.getElementById("oaw3Q"); if (qNew) qNew.focus();
    } else if (btn.hasAttribute("data-3thread")) {
      openChatThread(btn.getAttribute("data-3thread"));
    } else if (btn.hasAttribute("data-3delthread")) {
      deleteChatThread(btn.getAttribute("data-3delthread"));
    } else if (btn.hasAttribute("data-3renthread")) {
      renameChatThread(btn.getAttribute("data-3renthread"));
    } else if (btn.hasAttribute("data-3conn")) {
      toggleConnector(btn.getAttribute("data-3conn"), btn.getAttribute("data-3cname") || "");
    } else if (btn.hasAttribute("data-3probemcp")) {
      probeWorkspaceMcp(btn.getAttribute("data-3probemcp"));
    } else if (btn.hasAttribute("data-3rmd1mcp")) {
      var delMcpId = btn.getAttribute("data-3rmd1mcp");
      apiJson("/api/workspaces/" + encodeURIComponent(state.slug || "openaw") + "/mcp-servers/" + encodeURIComponent(delMcpId), { method: "DELETE" })
        .then(function () {
          state.workspaceMcpServers = (state.workspaceMcpServers || []).filter(function (s) { return s.id !== delMcpId; });
          drawDock();
        }).catch(function () {});
    } else if (btn.hasAttribute("data-3addmcp")) {
      var mUrl = window.prompt("Streamable HTTP MCP Server URL (e.g. https://mcp.aitherium.com/mcp):");
      if (mUrl && /^https?:\/\//i.test(mUrl.trim())) {
        var cleanUrl = mUrl.trim().slice(0, 260);
        var mName = window.prompt("Label for this MCP server:", cleanUrl.replace(/^https?:\/\//i, "").split("/")[0]) || "Custom MCP";
        var slugEnc = encodeURIComponent(state.slug || "openaw");
        apiJson("/api/workspaces/" + slugEnc + "/mcp-servers", {
          method: "POST",
          body: JSON.stringify({ name: mName.trim().slice(0, 60), url: cleanUrl, transport: "streamable-http", auth_type: "bearer" })
        }).then(function (r) {
          if (r.ok && r.data && r.data.server) {
            state.workspaceMcpServers = [r.data.server].concat(state.workspaceMcpServers || []);
            drawDock();
            probeWorkspaceMcp(r.data.server.id);
          } else {
            window.alert((r.data && r.data.error && r.data.error.message) || ("Could not register MCP server (HTTP " + r.status + ")."));
          }
        }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3rmmcp")) {
      var rIdx = parseInt(btn.getAttribute("data-3rmmcp"), 10);
      if (!isNaN(rIdx)) {
        state.customMcpServers.splice(rIdx, 1);
        try { localStorage.setItem("openaw.custom_mcp_v1", JSON.stringify(state.customMcpServers)); } catch (_) {}
        drawDock();
      }
    } else if (btn.hasAttribute("data-3tab")) {
      state.userPickedTab = true;
      openTab(btn.getAttribute("data-3tab"));
    } else if (btn.hasAttribute("data-3close")) {
      closeTab(btn.getAttribute("data-3close"));
    } else if (btn.hasAttribute("data-3show")) {
      state.rightOpen = true; draw();
    } else if (btn.hasAttribute("data-3hide")) {
      state.rightOpen = false; state.wide = false; draw();
    } else if (btn.hasAttribute("data-3wide")) {
      state.wide = !state.wide; draw();
    } else if (btn.hasAttribute("data-3build")) {
      state.mode = "build";
      state.activeWfpApp = null;
      var bPrompt = btn.getAttribute("data-3build") || "";
      draw();
      var bInp = root.querySelector("#oaw3Q");
      if (bInp) { if (bPrompt) bInp.value = bPrompt; bInp.focus(); }
    } else if (btn.hasAttribute("data-3copyurl")) {
      var uCopy = btn.getAttribute("data-3copyurl") || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(uCopy).then(function () { btn.textContent = "Copied!"; setTimeout(function () { btn.textContent = "Copy Share Link"; }, 1800); }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3mode")) {
      state.mode = btn.getAttribute("data-3mode");
      draw();
      var inp = document.getElementById("oaw3Q"); if (inp) inp.focus();
    } else if (btn.hasAttribute("data-3depth")) {
      state.depth = btn.getAttribute("data-3depth"); draw();
    } else if (btn.hasAttribute("data-3say")) {
      submitQuestion(btn.getAttribute("data-3say"));
    } else if (btn.hasAttribute("data-3get")) {
      installApp(btn.getAttribute("data-3get"), btn.getAttribute("data-3name") || btn.getAttribute("data-3get"));
    } else if (btn.hasAttribute("data-3rm")) {
      removeApp(btn.getAttribute("data-3rm"));
    } else if (btn.hasAttribute("data-3undo")) {
      var idx = parseInt(btn.getAttribute("data-3undo"), 10);
      if (state.chat[idx] && state.chat[idx].done) removeApp(state.chat[idx].done.slug, idx);
    } else if (btn.hasAttribute("data-3profile")) {
      if (typeof ctx.onOpenProfile === "function") ctx.onOpenProfile();
    } else if (btn.hasAttribute("data-3signup")) {
      if (typeof ctx.onSignUp === "function") ctx.onSignUp();
    } else if (btn.hasAttribute("data-3openspace")) {
      if (typeof ctx.onOpenSpace === "function") ctx.onOpenSpace(state.slug);
    } else if (btn.hasAttribute("data-3openos")) {
      if (typeof ctx.onOpenOsApp === "function") ctx.onOpenOsApp(btn.getAttribute("data-3openos"));
    }
  }

  function bindContainer(el) {
    if (el._oaw3Bound) return;
    el._oaw3Bound = true;
    bindGlobalHandlers(document.getElementById("oaw3GlobalDock"));

    el.addEventListener("keydown", function (e) {
      if (e.target && e.target.id === "oaw3Q" && e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        var form = e.target.closest("#oaw3Form");
        if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      }
    });

    el.addEventListener("submit", function (e) {
      var form = e.target.closest("#oaw3Form");
      if (!form) return;
      e.preventDefault();
      var inp = form.querySelector("#oaw3Q");
      var q = inp ? inp.value.trim() : "";
      if (q) {
        inp.value = "";
        inp.style.height = "38px";
        submitQuestion(q);
      }
    });

    el.addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "oaw3FileIn" && t.files && t.files.length) {
        Array.prototype.slice.call(t.files, 0, 4).forEach(function (file) {
          if (file.size > 64 * 1024) return;
          var fr = new FileReader();
          fr.onload = function () {
            state.attachments.push({ name: file.name, content: String(fr.result || "").slice(0, 48000) });
            draw();
          };
          fr.readAsText(file);
        });
        t.value = "";
      } else if (t.id === "oaw3ChatPersona") {
        state.chatPersona = t.value || "aither";
        try { localStorage.setItem("openaw.chat_persona", state.chatPersona); } catch (_) {}
      } else if (t.id === "oaw3ChatModel") {
        state.chatModel = t.value || "aither-auto";
        try { localStorage.setItem("openaw.chat_model", state.chatModel); } catch (_) {}
      } else if (t.id === "oaw3Compute") {
        state.compute = t.value === "local" ? "local" : "cloud";
        try { localStorage.setItem("openaw.compute", state.compute); } catch (_) {}
        if (state.compute === "local") {
          probeConnectedLocalNode().then(draw);
        } else {
          draw();
        }
      } else if (t.hasAttribute("data-3file")) {
        state.filePerms[t.getAttribute("data-3file")] = Boolean(t.checked);
        draw();
      }
    });

    el.addEventListener("input", function (e) {
      if (e.target && e.target.id === "oaw3Q") {
        e.target.style.height = "auto";
        e.target.style.height = Math.min(180, Math.max(38, e.target.scrollHeight)) + "px";
      } else if (e.target && e.target.id === "oaw3HistSearch") {
        state.historySearch = e.target.value || "";
        draw();
        var sInp = document.getElementById("oaw3HistSearch");
        if (sInp) { sInp.focus(); sInp.setSelectionRange(sInp.value.length, sInp.value.length); }
      }
    });

    el.addEventListener("click", handleActionClick);
  }

  function syncGlobalDock(ctx) {
    if (ctx && typeof ctx === "object") {
      state.ctx = Object.assign({}, state.ctx || {}, ctx);
      var nextSlug = String(ctx.slug || state.slug || "openaw").toLowerCase();
      state.slug = nextSlug;
      if (ctx.wsName) state.wsName = ctx.wsName;
      if (ctx.wsTag) state.wsTag = ctx.wsTag;
      if (state.loadedAuthKey !== (nextSlug + ":" + (ctx.signedIn ? "in" : "out"))) loadWorkspaceLiveData(nextSlug);
    }
    drawDock();
    syncGlobalAskBar();
  }

  function mount(container, ctx) {
    if (!container) return;
    state.container = container;
    state.ctx = ctx || {};
    var nextSlug = String((ctx && ctx.slug) || "openaw").toLowerCase();
    state.slug = nextSlug;
    state.wsName = (ctx && ctx.wsName) || nextSlug;
    state.wsTag = (ctx && ctx.wsTag) || ("w/" + nextSlug);
    bindContainer(container);
    draw();
    syncGlobalAskBar();
    if (pendingGlobalQ) {
      var pq = pendingGlobalQ;
      pendingGlobalQ = null;
      setTimeout(function () { submitQuestion(pq); }, 20);
    }
    if (state.loadedSlug !== nextSlug) {
      loadWorkspaceLiveData(nextSlug);
    }
    if (ctx && ctx.signedIn) {
      loadChatModels();
    }
  }

  var pendingGlobalQ = null;

  function ensureGlobalAskBar() {
    ensureStyles();
    if (document.getElementById("oaw3GlobalAsk")) return;
    var wrap = document.createElement("div");
    wrap.id = "oaw3GlobalAsk";
    wrap.className = "oaw3-gask";
    wrap.innerHTML =
      '<form class="oaw3-gask-in" id="oaw3GlobalForm" autocomplete="off">' +
        '<button type="button" class="oaw3-mode on" id="oaw3GModeAsk" data-gmode="ask" style="padding:4px 9px;font-size:11.5px">Ask</button>' +
        '<button type="button" class="oaw3-mode" id="oaw3GModeAgent" data-gmode="agent" style="padding:4px 9px;font-size:11.5px">Agent</button>' +
        '<button type="button" class="oaw3-mode" id="oaw3GModeRes" data-gmode="research" style="padding:4px 9px;font-size:11.5px">Research</button>' +
        '<input id="oaw3GQ" type="search" aria-label="Ask anything from any page" placeholder="Ask anything, search workspaces, or search the web…">' +
        '<button type="submit" class="oaw3-go" id="oaw3GGo" style="height:34px;padding:0 13px">Send</button>' +
      '</form>';
    document.body.appendChild(wrap);

    wrap.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-gmode]");
      if (!btn) return;
      var gm = btn.getAttribute("data-gmode");
      state.mode = gm === "research" ? "research" : gm === "agent" ? "agent" : "ask";
      syncGlobalAskBar();
      var inp = document.getElementById("oaw3GQ");
      if (inp) inp.focus();
    });

    wrap.addEventListener("submit", function (e) {
      e.preventDefault();
      var inp = document.getElementById("oaw3GQ");
      var q = inp ? inp.value.trim() : "";
      if (!q) return;
      inp.value = "";
      if (document.getElementById("oaw3Root")) {
        submitQuestion(q);
      } else {
        pendingGlobalQ = q;
        var homeBtn = document.querySelector('[data-act="gohome"]');
        if (homeBtn) homeBtn.click();
      }
    });
  }

  function syncGlobalAskBounds() {
    var wrap = document.getElementById("oaw3GlobalAsk");
    var mainEl = document.getElementById("main");
    if (!wrap || !mainEl) return;
    if (window.innerWidth <= 900) {
      wrap.style.left = "12px";
      wrap.style.right = "12px";
      return;
    }
    var rect = mainEl.getBoundingClientRect();
    if (rect.width > 120) {
      wrap.style.left = Math.max(12, Math.round(rect.left) + 12) + "px";
      wrap.style.right = Math.max(12, Math.round(window.innerWidth - rect.right) + 12) + "px";
    }
  }

  function syncGlobalAskBar() {
    ensureGlobalAskBar();
    var wrap = document.getElementById("oaw3GlobalAsk");
    if (!wrap) return;
    var isEmbed = document.documentElement.classList.contains("oaw-embed-msgr");
    var hasInlineAsk = Boolean(document.getElementById("oaw3Root"));
    var signinEl = document.getElementById("signin");
    var signinOpen = Boolean(signinEl && !signinEl.hidden && signinEl.innerHTML.trim());
    var show = !isEmbed && !hasInlineAsk && !signinOpen && !(state.wide && state.rightOpen);
    wrap.classList.toggle("on", show);
    try {
      document.body.classList.toggle("oaw3-gask-on", show);
      if (!hasInlineAsk) document.body.classList.remove("oaw3-active");
    } catch (_) {}
    if (show) syncGlobalAskBounds();
    var bAsk = document.getElementById("oaw3GModeAsk");
    var bAgent = document.getElementById("oaw3GModeAgent");
    var bRes = document.getElementById("oaw3GModeRes");
    var bGo = document.getElementById("oaw3GGo");
    var bInp = document.getElementById("oaw3GQ");
    if (bAsk) bAsk.classList.toggle("on", state.mode !== "research" && state.mode !== "agent");
    if (bAgent) bAgent.classList.toggle("on", state.mode === "agent");
    if (bRes) bRes.classList.toggle("on", state.mode === "research");
    if (bGo) bGo.textContent = state.mode === "research" ? "Research" : state.mode === "agent" ? "Run Agent" : "Send";
    if (bInp) bInp.placeholder = state.mode === "research"
      ? "Deep Research with cited sources…"
      : state.mode === "agent"
        ? "Agent Mode — autonomous Workspace Twin execution (A2A)…"
        : "Ask anything, search workspaces, or search the web…";
  }

  if (typeof window !== "undefined") {
    var startGlobalAskObserver = function () {
      syncGlobalAskBar();
      var mainEl = document.getElementById("main");
      if (mainEl && typeof MutationObserver !== "undefined") {
        try {
          new MutationObserver(function () { syncGlobalAskBar(); }).observe(mainEl, { childList: true });
        } catch (_) {}
      }
      var siEl = document.getElementById("signin");
      if (siEl && typeof MutationObserver !== "undefined") {
        try {
          new MutationObserver(function () { drawDock(); syncGlobalAskBar(); }).observe(siEl, { attributes: true, childList: true });
        } catch (_) {}
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startGlobalAskObserver, { once: true });
    } else {
      setTimeout(startGlobalAskObserver, 0);
    }
  }

  window.OpenAW3Pane = {
    mount: mount,
    syncGlobalDock: syncGlobalDock,
    openTab: function (tabId) { state.userPickedTab = true; openTab(tabId); },
    openMessenger: function (peerLogin) {
      state.userPickedTab = true;
      state.rightOpen = true;
      if (peerLogin) {
        state.pendingMsgrPeer = String(peerLogin).replace(/^@/, "").trim();
        state.mountedMsgrKey = "";
      }
      openTab("Messenger");
    },
    isDockOpen: function () {
      return Boolean(state.rightOpen && !document.body.classList.contains("oaw3-dock-hidden"));
    },
    closeDock: function () {
      state.rightOpen = false;
      state.wide = false;
      drawDock();
      syncGlobalAskBar();
    },
    setWorkspace: function (slug, name, tag) {
      state.slug = String(slug || "openaw").toLowerCase();
      if (name) state.wsName = name;
      if (tag) state.wsTag = tag;
      loadWorkspaceLiveData(state.slug);
      drawDock();
    }
  };
})();
