/* openAW 3-Pane Workspace Shell (Chat + Unified AitherOS Right Workspace Pane)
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
      ".oaw3-msgr-bar{flex:none;height:34px;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 12px;border:0;border-top:1px solid var(--line);background:var(--glass-bg,var(--surface-2));color:var(--ink);font:650 12px/1 var(--font,sans-serif);cursor:pointer;width:100%;text-align:left}",
      ".oaw3-msgr-bar:hover{background:color-mix(in srgb,var(--accent) 10%,var(--surface-2));border-top-color:var(--accent)}",
      ".oaw3-msgr-bar.on{background:color-mix(in srgb,var(--accent) 14%,var(--sheet));border-top-color:var(--accent);color:var(--accent)}",
      ".oaw3-msgr-bar-l{display:inline-flex;align-items:center;gap:8px;min-width:0}",
      ".oaw3-msgr-dot{width:8px;height:8px;border-radius:50%;background:var(--accent,#38BDF8);flex:none}",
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
      "body.oaw3-dock-on.oaw3-dock-closed:not(.oaw3-dock-hidden):not(.oaw3-active) .oaw3-reopen{display:inline-flex;bottom:56px}",
      "@media(max-width:900px){body.oaw3-dock-on.oaw3-dock-closed .oaw-dock-wrap{bottom:calc(var(--tabbar,58px) + 8px) !important}}",
      "body.oaw3-dock-on #members:not(.open){display:none !important}",
      "body.oaw3-dock-on.oaw3-dock-closed .oaw3-gdock{display:none !important}",
      "body.oaw3-dock-on.oaw3-dock-wide #main{overflow:hidden !important;visibility:hidden !important;pointer-events:none !important}",
      ".oaw3-gdock{position:relative;height:100%;min-height:0;border-left:1px solid var(--line);background:var(--sheet);display:flex;flex-direction:column;min-width:0;overflow:hidden;z-index:25;transition:opacity .18s ease,transform .18s ease}",
      "html.oaw-embed-msgr .oaw3-gdock,html.oaw-embed-msgr .oaw3-reopen,body.oaw3-dock-hidden .oaw3-gdock,body.oaw3-dock-hidden .oaw3-reopen,body.oaw-os-active .oaw3-reopen,body.oaw-os-active .oaw3-gask,body.oaw-view-workspace .oaw3-reopen,body.oaw-view-workspace .oaw3-gask,body.oaw-view-messenger .oaw3-reopen,body.oaw-view-messenger .oaw3-gask,body.oaw-view-feed .oaw3-reopen,body.oaw-view-feed .oaw3-gask{display:none !important}",
      ".oaw3-reopen{position:fixed;right:16px;bottom:16px;top:auto;z-index:50;display:none;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid var(--line-strong,var(--line));background:color-mix(in srgb,var(--sheet) 94%,transparent);backdrop-filter:blur(10px);color:var(--ink);font:650 12px/1 var(--font,sans-serif);cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.45)}",
      ".oaw3-reopen:hover{border-color:var(--accent);color:var(--accent)}",
      "@media(max-width:900px){body.oaw3-dock-on.oaw3-dock-closed:not(.oaw3-dock-hidden):not(.oaw3-active) .oaw3-reopen,.oaw3-reopen{top:8px !important;bottom:auto !important;right:10px !important;padding:6px 10px;font-size:11.5px}}",
      ".oaw3-mid.is-empty .oaw3-stage{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}",
      ".oaw3-mid.is-empty .oaw3-flow{flex:1;min-height:0;width:100%;overflow:auto;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:24px 20px}",
      ".oaw3-mid.is-empty .oaw3-hello{min-height:0;padding:0 8px 6px;gap:8px}",
      ".oaw3-mid.is-empty .oaw3-ask{width:100%;border-top:0;background:transparent;padding:8px 18px 16px}",
      ".oaw3-mid:not(.is-empty) .oaw3-stage{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}",
      ".oaw3-empty-sub{margin:8px 0 0;font-size:12.5px;color:var(--muted);text-align:center}",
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
      ".oaw3-mb-wrap{display:flex;flex-direction:column;gap:8px;min-height:0}",
      ".oaw3-mb-folders{display:flex;align-items:center;gap:5px;flex-wrap:wrap}",
      ".oaw3-mb-ftab{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:8px;padding:4px 9px;font-size:11.5px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}",
      ".oaw3-mb-ftab:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-mb-ftab.on{border-color:var(--accent);background:var(--accent-soft,rgba(56,189,248,.14));color:var(--accent)}",
      ".oaw3-mb-cnt{font:700 10px var(--mono,monospace);padding:1px 5px;border-radius:999px;background:var(--paper);color:var(--ink)}",
      ".oaw3-mb-split{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-height:0}",
      "@media(min-width:980px){body.oaw3-dock-wide .oaw3-mb-split{grid-template-columns:minmax(260px,340px) minmax(0,1fr);align-items:start}}",
      ".oaw3-mb-list{display:flex;flex-direction:column;gap:4px;max-height:300px;overflow-y:auto;padding:4px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}",
      "body.oaw3-dock-wide .oaw3-mb-list{max-height:calc(100dvh - 250px)}",
      ".oaw3-mb-row{border:1px solid transparent;background:var(--sheet);color:var(--ink);border-radius:8px;padding:8px 10px;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:3px;width:100%}",
      ".oaw3-mb-row:hover{border-color:var(--line-strong,var(--line));background:var(--surface-2)}",
      ".oaw3-mb-row.on{border-color:var(--accent);background:var(--accent-soft,rgba(56,189,248,.12))}",
      ".oaw3-mb-row-top{display:flex;align-items:center;gap:6px;font:600 10.5px var(--mono,monospace);color:var(--muted)}",
      ".oaw3-mb-dot{width:7px;height:7px;border-radius:50%;flex:none}",
      ".oaw3-mb-row-sub{font-size:12.5px;font-weight:700;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-mb-row-snip{font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-mb-pane{display:flex;flex-direction:column;gap:10px;min-width:0}",
      "body.oaw3-dock-on #aither-theme-btn,body.oaw3-dock-on .aither-theme-fab{right:calc(var(--oaw3-rw,460px) + 14px) !important}",
      "body.oaw3-dock-on.oaw3-dock-closed #aither-theme-btn,body.oaw3-dock-on.oaw3-dock-closed .aither-theme-fab{right:14px !important}",
      "@media(max-width:1080px){body.oaw3-dock-on #aither-theme-btn,body.oaw3-dock-on .aither-theme-fab{right:14px !important;bottom:calc(var(--tabbar,58px) + 16px) !important}}",
      ".oaw3-gask{position:fixed;left:72px;right:16px;bottom:10px;z-index:45;display:none;justify-content:center;pointer-events:none}",
      "body.oaw3-dock-on:not(.oaw3-dock-closed) .oaw3-gask{right:calc(var(--oaw3-rw,460px) + 16px)}",
      "body.oaw3-dock-on.oaw3-dock-wide .oaw3-gask{display:none !important}",
      ".oaw3-gask.on{display:flex}",
      ".oaw3-gask-in{pointer-events:auto;width:min(740px,100%);display:flex;align-items:center;gap:8px;border:1.5px solid var(--line-strong,var(--line));background:color-mix(in srgb,var(--sheet) 94%,transparent);backdrop-filter:blur(12px);border-radius:16px;padding:6px 8px 6px 12px;box-shadow:0 12px 36px rgba(0,0,0,.45)}",
      ".oaw3-gask-in:focus-within{border-color:var(--accent)}",
      ".oaw3-gask-in input{flex:1;min-width:0;border:0;background:transparent;color:var(--ink);font-size:14px;height:36px;outline:0}",
      ".oaw3-gask-in input::placeholder{color:var(--muted)}",
      "body.oaw3-gask-on #main{padding-bottom:108px !important}",
      "body.oaw3-gask-on .oaw-p5-page,body.oaw3-gask-on .mbody,body.oaw3-gask-on .feed-list{padding-bottom:116px !important}",
      "body.oaw3-gask-on #main>*:last-child{margin-bottom:24px}",
      "@media(max-width:1080px){body.oaw3-dock-on.oaw3-dock-wide #main{visibility:visible !important;pointer-events:auto !important}.oaw3-gdock{position:fixed;inset:0 0 0 auto;width:min(var(--oaw3-rw,460px),100vw);z-index:60;box-shadow:-16px 0 48px rgba(0,0,0,.55)}body.oaw3-dock-wide .oaw3-gdock{width:100vw !important;left:0 !important}}",
      "@media(max-width:900px){.oaw3-gask{left:12px !important;right:12px !important;bottom:calc(var(--tabbar,58px) + 10px)}.oaw3-ask{padding:8px 12px calc(var(--tabbar,58px) + 14px) !important}.oaw3-gdock{bottom:var(--tabbar,58px)}#aither-theme-btn,.aither-theme-fab{bottom:calc(var(--tabbar,58px) + 12px) !important}}",
      "@media(max-width:640px){.oaw3-gask-in{flex-wrap:wrap;gap:6px;padding:6px 8px 6px 12px}.oaw3-gask-in [data-gmode]{display:none}.oaw3-gask-in:focus-within [data-gmode]{display:inline-flex}.oaw3-gask-in input{order:1;min-width:160px}.oaw3-gask-in .oaw3-go{order:2}.oaw3-gask-in [data-gmode]{order:3}}",
      ".oaw3-mid{display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--paper);position:relative}",
      ".oaw3-bar{position:relative;z-index:70;overflow:visible !important;height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid var(--line);background:var(--paper);flex:none;min-width:0}",
      ".oaw3-bar .space-more-menu{z-index:260;max-height:min(76dvh,calc(100dvh - 76px));overflow-y:auto}",
      ".oaw3-stage{position:relative;z-index:1}",
      ".oaw3-msg-act-home{border-color:var(--accent-line,var(--accent)) !important;color:var(--accent) !important;background:var(--accent-soft) !important;font-weight:600}",
      ".oaw3-msg-act-home:hover{background:var(--accent) !important;color:var(--accent-ink,#03101E) !important}",
      ".oaw3-sh-bd{position:fixed;inset:0;z-index:460;background:rgba(4,5,8,.68);display:flex;align-items:center;justify-content:center;padding:16px}",
      ".oaw3-sh-card{width:min(460px,calc(100vw - 24px));max-height:88dvh;overflow-y:auto;background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:14px;padding:18px;box-shadow:var(--glass-shadow,var(--shadow));color:var(--ink);display:flex;flex-direction:column;gap:12px}",
      ".oaw3-sh-hd{display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".oaw3-sh-hd h3{margin:0;font-size:15.5px;font-weight:700;color:var(--ink)}",
      ".oaw3-sh-fld{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--muted)}",
      ".oaw3-sh-fld input,.oaw3-sh-fld select{width:100%;box-sizing:border-box;min-height:36px;padding:6px 10px;border-radius:8px;border:1px solid var(--line-strong,var(--line));background:var(--paper);color:var(--ink);font:13px var(--font,sans-serif)}",
      ".oaw3-sh-seg{display:grid;grid-template-columns:1fr 1fr;gap:6px}",
      ".oaw3-sh-seg button{min-height:34px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);color:var(--muted);font:600 12.5px var(--font,sans-serif);cursor:pointer}",
      ".oaw3-sh-seg button.on{border-color:var(--accent);background:var(--accent-soft);color:var(--ink)}",
      ".oaw3-sh-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-top:6px;border-top:1px solid var(--line)}",
      ".oaw3-ws-title{font-weight:600;font-size:12.5px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:64px;flex-shrink:0}",
      ".oaw3-ws-tag{font-family:var(--mono,monospace);font-size:11px;color:var(--muted);padding:2px 7px;border-radius:6px;border:1px solid var(--line);background:var(--surface-2);white-space:nowrap;flex-shrink:0}",
      ".oaw3-ib{border:1px solid transparent;background:transparent;color:var(--muted);height:32px;padding:0 9px;border-radius:8px;display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0}",
      ".oaw3-ib:hover{background:var(--surface-2);color:var(--ink);border-color:var(--line)}",
      ".oaw3-flow{flex:1;overflow:auto;padding:22px 20px}",
      ".oaw3-col{max-width:740px;margin:0 auto;display:flex;flex-direction:column;gap:14px}",
      ".oaw3-hello{min-height:0;width:100%;max-width:820px;margin:0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;padding:12px 6px}",
      ".oaw3-hello h1{margin:0;font-size:clamp(19px,2.2vw,24px);font-weight:700;letter-spacing:-.025em;color:var(--ink)}",
      ".oaw3-home-stage{margin:auto;width:100%;max-width:720px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px 16px 10px;text-align:center}",
      ".oaw3-home-emblem{width:42px;height:42px;border-radius:11px;opacity:.24;filter:grayscale(1) contrast(1.1);pointer-events:none;user-select:none}",
      ".oaw3-home-stage h1{margin:0;font:500 20px/1.28 var(--font,Inter,system-ui,sans-serif);color:var(--ink);letter-spacing:-.02em}",
      ".oaw3-home-sub{margin:0;max-width:540px;font:400 13px/1.45 var(--font,Inter,system-ui,sans-serif);color:var(--muted)}",
      ".oaw3-home-starters{max-width:720px;width:100%;margin:0 auto 8px;display:flex;flex-direction:column;gap:1px;padding:0 4px}",
      ".oaw3-home-starters[hidden]{display:none !important}",
      ".oaw3-starter-row{display:inline-flex;align-items:center;gap:8px;width:fit-content;max-width:100%;border:0;background:transparent;color:var(--ink-2,var(--muted));padding:4px 7px;border-radius:7px;font:450 12px/1.35 var(--font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer;transition:background .12s,color .12s}",
      ".oaw3-starter-row:hover{background:var(--hover);color:var(--ink)}",
      ".oaw3-starter-ic{width:15px;height:15px;display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--accent);opacity:.85}",
      ".oaw3-capsule{position:relative;container-type:inline-size;max-width:720px;width:100%;min-width:0;margin:0 auto;display:flex;flex-direction:column;gap:3px;padding:4px;border-radius:16px;background:var(--sheet);border:1px solid var(--line);box-shadow:var(--glass-shadow,var(--shadow))}",
      ".oaw3-slash-pop{position:absolute;left:0;right:0;bottom:calc(100% + 8px);z-index:125;max-height:min(320px,48dvh);overflow-y:auto;padding:5px;border-radius:12px;background:var(--sheet);border:1px solid var(--line-strong,var(--line));box-shadow:var(--glass-shadow,var(--shadow));display:flex;flex-direction:column;gap:1px}",
      ".oaw3-slash-pop[hidden]{display:none !important}",
      ".oaw3-slash-it{display:flex;align-items:center;gap:9px;width:100%;border:0;background:transparent;color:var(--ink);padding:6px 9px;border-radius:7px;font:450 12px/1.3 var(--font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer;transition:background .1s}",
      ".oaw3-slash-it:hover,.oaw3-slash-it.on{background:var(--hover)}",
      ".oaw3-slash-ic{width:15px;height:15px;display:inline-flex;align-items:center;justify-content:center;color:var(--muted);flex:none}",
      ".oaw3-slash-cmd{font-weight:560;color:var(--ink);white-space:nowrap;flex:none}",
      ".oaw3-slash-desc{color:var(--muted);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}",
      ".oaw3-mention-pop{position:absolute;left:0;right:0;bottom:calc(100% + 8px);z-index:126;max-height:min(320px,48dvh);overflow-y:auto;padding:5px;border-radius:12px;background:var(--sheet);border:1px solid var(--line-strong,var(--line));box-shadow:var(--glass-shadow,var(--shadow));display:flex;flex-direction:column;gap:1px}",
      ".oaw3-mention-pop[hidden]{display:none !important}",
      ".oaw3-mention-it{display:flex;align-items:center;gap:9px;width:100%;border:0;background:transparent;color:var(--ink);padding:6px 9px;border-radius:7px;font:450 12px/1.3 var(--font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer;transition:background .1s}",
      ".oaw3-mention-it:hover,.oaw3-mention-it.on{background:var(--hover)}",
      ".oaw3-mention-av{width:20px;height:20px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font:700 10.5px/1 var(--font);background:var(--active);color:var(--ink);flex:none}",
      ".oaw3-mention-handle{font-weight:600;color:var(--ink);white-space:nowrap;flex:none}",
      ".oaw3-mention-desc{color:var(--muted);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}",
      ".oaw3-mention-tag{font:600 10px/1 var(--mono,monospace);color:var(--muted);padding:2px 6px;border-radius:999px;border:1px solid var(--line);flex:none}",
      ".oaw3-cap-top{display:flex;align-items:center;gap:4px;padding:1px 4px 1px;flex-wrap:nowrap;min-width:0;overflow:visible}",
      ".oaw3-cap-wrap{position:relative;display:inline-flex;align-items:center;flex:0 1 auto;max-width:100%;min-width:0}",
      ".oaw3-cap-pill{height:24px;padding:0 8px;border-radius:999px;border:1px solid transparent;background:transparent;color:var(--muted);display:inline-flex;align-items:center;gap:5px;font:500 11.5px var(--font,Inter,system-ui,sans-serif);cursor:pointer;white-space:nowrap;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;transition:background .12s,color .12s,border-color .12s}",
      ".oaw3-cap-pill>span{overflow:hidden;text-overflow:ellipsis;min-width:0}",
      ".oaw3-cap-pill:hover{background:var(--hover);color:var(--ink)}",
      ".oaw3-cap-pill.on{background:var(--active);border-color:var(--line-strong,var(--line));color:var(--ink)}",
      ".oaw3-cap-pill.oaw3-cap-byoa{flex:0 0 auto;margin-left:auto;border-color:var(--accent-line,var(--accent));background:var(--accent-soft);color:var(--accent);font-weight:580}",
      ".oaw3-cap-pill.oaw3-cap-byoa:hover{background:var(--accent);border-color:var(--accent);color:var(--accent-ink,#03101E) !important}",
      "@container (max-width:440px){.oaw3-cap-pill{padding:0 6px;gap:4px;font-size:11px}.oaw3-cap-pill.oaw3-cap-byoa{width:26px;padding:0;justify-content:center}.oaw3-cap-pill.oaw3-cap-byoa>span{display:none}}",
      ".oaw3-cap-pop{position:absolute;left:0;bottom:calc(100% + 8px);z-index:115;min-width:236px;max-width:min(290px,calc(100vw - 24px));max-height:min(340px,55dvh);overflow-y:auto;background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:12px;padding:5px;box-shadow:var(--glass-shadow,var(--shadow));display:flex;flex-direction:column;gap:1px}",
      ".oaw3-cap-pop[hidden]{display:none !important}",
      ".oaw3-tl-rail{position:absolute;left:8px;top:50%;transform:translateY(-50%);z-index:35;display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 5px;border-radius:999px}",
      ".oaw3-tl-rail[hidden]{display:none !important}",
      ".oaw3-tl-dot{width:6px;height:6px;border-radius:999px;border:0;padding:0;background:var(--line-strong,var(--line));cursor:pointer;transition:background .12s,transform .12s,height .12s}",
      ".oaw3-tl-dot:hover,.oaw3-tl-dot.on{background:var(--accent);transform:scale(1.18)}",
      ".oaw3-tl-dot.on{height:14px}",
      ".oaw3-tl-card{position:absolute;left:calc(100% + 10px);top:50%;transform:translateY(-50%);width:276px;max-height:min(340px,62dvh);overflow-y:auto;background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:12px;padding:10px 8px;box-shadow:var(--glass-shadow,var(--shadow));display:none;flex-direction:column;gap:2px}",
      ".oaw3-tl-rail:hover .oaw3-tl-card,.oaw3-tl-rail:focus-within .oaw3-tl-card{display:flex}",
      ".oaw3-tl-hd{padding:2px 8px 6px;display:flex;flex-direction:column;gap:2px}",
      ".oaw3-tl-hd b{font:600 12.5px var(--font,Inter,system-ui,sans-serif);color:var(--ink)}",
      ".oaw3-tl-hd span{font:500 11px var(--font,Inter,system-ui,sans-serif);color:var(--muted)}",
      ".oaw3-tl-row{display:flex;align-items:baseline;gap:8px;width:100%;border:0;background:transparent;color:var(--ink-2,var(--ink));padding:5px 8px;border-radius:7px;font:450 12px/1.35 var(--font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer}",
      ".oaw3-tl-row:hover{background:var(--hover);color:var(--ink)}",
      ".oaw3-tl-time{font:500 10.5px var(--mono,monospace);color:var(--muted);white-space:nowrap;flex:none}",
      ".oaw3-tl-txt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      "@media(max-width:760px){.oaw3-tl-rail{display:none !important}}",
      ".oaw3-ccard{border:1px solid rgba(255,255,255,.10);border-radius:12px;background:linear-gradient(180deg,rgba(255,255,255,.048) 0%,rgba(255,255,255,.016) 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 8px 24px rgba(0,0,0,.42);padding:11px 12px;display:flex;flex-direction:column;gap:7px;transition:transform .14s,border-color .14s,box-shadow .14s}",
      ".oaw3-ccard:hover{border-color:rgba(255,255,255,.18);transform:translateY(-2px);box-shadow:inset 0 1px 0 rgba(255,255,255,.15),0 14px 32px rgba(0,0,0,.55)}",
      ".oaw3-ccard-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;font:600 11px var(--mono,monospace);text-transform:uppercase;letter-spacing:.07em;color:var(--muted)}",
      ".oaw3-ccard-dot{width:6px;height:6px;border-radius:50%;background:var(--accent);box-shadow:0 0 8px var(--accent);flex:none}",
      ".oaw3-ccard-list{display:flex;flex-direction:column;gap:3px}",
      ".oaw3-ccard-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;border:0;background:transparent;color:var(--ink-2,var(--ink));padding:5px 7px;border-radius:7px;font:500 12.2px var(--font);text-align:left;cursor:pointer;transition:background .1s,color .1s}",
      ".oaw3-ccard-btn:hover{background:rgba(255,255,255,.07);color:var(--ink)}",
      ".oaw3-ccard-btn small{font:500 10.5px var(--mono,monospace);color:var(--muted);flex:none}",
      ".oaw3-ccard-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}",
      ".oaw3-ctile{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.025);color:var(--ink-2,var(--ink));border-radius:8px;padding:6px 8px;font:550 11.8px var(--font);text-align:left;cursor:pointer;transition:background .12s,border-color .12s,transform .12s}",
      ".oaw3-ctile:hover{background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.18);color:var(--ink);transform:translateY(-1px)}",
      ".oaw3-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;max-width:620px}",
      ".oaw3-chip{border:1px solid var(--line);background:var(--sheet);color:var(--ink);border-radius:999px;padding:8px 14px;font-size:13px;font-weight:550;cursor:pointer;transition:border-color .12s,background .12s;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".oaw3-chip:hover{border-color:var(--accent);background:var(--surface-2);text-decoration:none}",
      ".oaw3-chip.oaw3-chip-portal{border-color:var(--accent);background:var(--accent-soft,rgba(56,189,248,.14));color:var(--accent);font-weight:700}",
      ".oaw3-agb{background:var(--sheet);border:1px solid var(--accent-line,rgba(56,189,248,.35));border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:12px}",
      ".oaw3-agb-hd{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}",
      ".oaw3-agb-who{display:flex;align-items:center;gap:10px;min-width:0}",
      ".oaw3-agb-ic{width:34px;height:34px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:var(--accent-soft,rgba(56,189,248,.14));border:1px solid var(--accent-line,rgba(56,189,248,.35));font-size:16px;flex:none}",
      ".oaw3-agb-title{display:block;font-size:14.5px;font-weight:750;color:var(--ink)}",
      ".oaw3-agb-sub{font-size:12px;color:var(--muted)}",
      ".oaw3-agb-badge{font-family:var(--mono,monospace);font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:999px;border:1px solid var(--accent-line,rgba(56,189,248,.4));background:var(--accent-soft,rgba(56,189,248,.12));color:var(--accent);white-space:nowrap}",
      ".oaw3-agb-goal{margin:0;padding:9px 11px;border-radius:10px;background:var(--surface-2);border:1px solid var(--line);font-size:13px;line-height:1.5;color:var(--ink)}",
      ".oaw3-agb-sec{display:flex;flex-direction:column;gap:6px}",
      ".oaw3-agb-lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}",
      ".oaw3-agb-tpls{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:7px}",
      ".oaw3-agb-tpl{text-align:left;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);border-radius:10px;padding:9px 10px;cursor:pointer;display:flex;flex-direction:column;gap:3px;transition:border-color .12s,background .12s}",
      ".oaw3-agb-tpl:hover,.oaw3-agb-tpl.on{border-color:var(--accent);background:var(--accent-soft,rgba(56,189,248,.12))}",
      ".oaw3-agb-tpl b{font-size:12.5px;color:var(--ink)}",
      ".oaw3-agb-tpl span{font-size:11.5px;color:var(--muted);line-height:1.35}",
      ".oaw3-agb-pills{display:flex;flex-wrap:wrap;gap:6px}",
      ".oaw3-agb-pill{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:999px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:border-color .12s,color .12s,background .12s}",
      ".oaw3-agb-pill:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-agb-pill.on{border-color:var(--accent);background:var(--accent-soft,rgba(56,189,248,.16));color:var(--ink)}",
      ".oaw3-agb-acts{display:flex;flex-wrap:wrap;gap:7px;align-items:center;padding-top:8px;border-top:1px solid var(--line)}",
      ".oaw3-agb-note{font-size:12px;padding:7px 10px;border-radius:8px;border:1px solid var(--accent-line,rgba(56,189,248,.35));background:var(--accent-soft,rgba(56,189,248,.10));color:var(--ink)}",
      ".oaw3-agb-note.err{border-color:rgba(245,158,11,.5);background:rgba(245,158,11,.12);color:#FCD34D}",
      ".oaw3-agb-saved{display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid var(--line)}",
      ".oaw3-agb-srow{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 9px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);font-size:12px}",
      ".oaw3-agb-hint{font-size:11.5px;color:var(--muted);line-height:1.45}",
      ".oaw3-me{align-self:flex-end;max-width:82%;background:var(--surface-2);border:1px solid var(--line);border-radius:13px;padding:7px 12px;font-size:12.5px;color:var(--ink)}",
      ".oaw3-bot{display:flex;flex-direction:column;gap:8px;max-width:92%}",
      ".oaw3-ans{background:var(--sheet);border:1px solid var(--line);border-radius:13px;padding:12px 14px;font-size:12.5px;line-height:1.58;color:var(--ink)}",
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
      ".oaw3-srcs{margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}",
      ".oaw3-srcs>summary{list-style:none}",
      ".oaw3-srcs>summary::-webkit-details-marker{display:none}",
      ".oaw3-srcs-pill{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:5px 10px;border-radius:999px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink-2,var(--ink));font-size:11.5px;font-weight:600;cursor:pointer;user-select:none;transition:border-color .14s,background .14s,color .14s}",
      ".oaw3-srcs-pill:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-srcs[open]>.oaw3-srcs-pill{border-color:var(--accent);background:var(--accent-soft);color:var(--ink)}",
      ".oaw3-srcs-ic{color:var(--accent);font-size:11px;flex:none}",
      ".oaw3-srcs-lbl{white-space:nowrap;flex:none}",
      ".oaw3-srcs-doms{font-size:11px;font-weight:400;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}",
      ".oaw3-srcs-chev{font-size:11px;color:var(--muted);flex:none;transition:transform .14s}",
      ".oaw3-srcs[open]>.oaw3-srcs-pill .oaw3-srcs-chev{transform:rotate(90deg)}",
      ".oaw3-srcs-list{display:flex;flex-direction:column;gap:6px;margin-top:8px}",
      ".oaw3-cit{cursor:pointer}",
      ".oaw3-src{display:flex;flex-direction:column;gap:2px;padding:7px 10px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);text-decoration:none;color:var(--ink)}",
      ".oaw3-src:hover,.oaw3-src.hl{border-color:var(--accent)}",
      ".oaw3-src b{font-size:12.5px;color:var(--ink)}",
      ".oaw3-src span{font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-act{border:1px solid var(--accent);border-radius:12px;background:var(--sheet);padding:12px 14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}",
      ".oaw3-act-warn{border-color:var(--gold,var(--accent))}",
      ".oaw3-act-body{flex:1;min-width:170px}",
      ".oaw3-act-body b{display:block;font-size:13.5px;color:var(--ink);margin-bottom:2px}",
      ".oaw3-act-body span{font-size:12px;color:var(--muted);line-height:1.45;display:block}",
      ".oaw3-ask{padding:6px 14px 14px;border-top:0;background:transparent;flex:none}",
      ".oaw3-box{width:100%;min-width:0;margin:0;display:flex;flex-direction:column;gap:4px;border:1px solid var(--line);background:var(--surface-2,var(--sheet));border-radius:13px;padding:10px 11px 8px;transition:border-color .14s;box-sizing:border-box}",
      ".oaw3-box:focus-within{border-color:var(--accent)}",
      ".oaw3-box textarea,.oaw3-box input{width:100%;min-width:0;box-sizing:border-box;border:0;background:transparent;color:var(--ink);font:13.5px/1.48 var(--font,system-ui,sans-serif);height:52px;min-height:52px;max-height:240px;resize:none;padding:4px 5px;margin:0;outline:0;overflow-y:auto;scrollbar-width:thin}",
      ".oaw3-box textarea::placeholder,.oaw3-box input::placeholder{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw3-box-bar{display:flex;align-items:center;gap:4px;padding-top:3px;min-height:28px;min-width:0;flex-wrap:nowrap}",
      ".oaw3-ag-wrap{position:relative;display:inline-flex;align-items:center;min-width:0}",
      ".oaw3-ag-plus{width:25px;height:25px;border-radius:999px;border:1px solid var(--line);background:rgba(255,255,255,.04);color:var(--ink-2,var(--ink));display:inline-flex;align-items:center;justify-content:center;font-size:15px;line-height:1;cursor:pointer;transition:background .12s,border-color .12s,color .12s;flex:none}",
      ".oaw3-ag-plus:hover,.oaw3-ag-plus.on{background:var(--surface-2);border-color:var(--line-strong,var(--line));color:var(--ink)}",
      ".oaw3-ag-trig{height:25px;border-radius:7px;border:0;background:transparent;color:var(--ink-2,var(--muted));padding:0 6px;display:inline-flex;align-items:center;gap:4px;font:520 11.5px var(--font);cursor:pointer;white-space:nowrap;min-width:0;overflow:hidden;transition:background .12s,color .12s}",
      ".oaw3-ag-trig>span{overflow:hidden;text-overflow:ellipsis;min-width:0}",
      ".oaw3-ag-trig:hover,.oaw3-ag-trig.on{background:var(--hover);color:var(--ink)}",
      ".oaw3-ag-trig-dim{color:var(--muted);font-weight:500;flex-shrink:1}",
      ".oaw3-ag-pop{position:absolute;left:0;bottom:calc(100% + 10px);z-index:95;min-width:236px;max-width:min(300px,calc(100vw - 24px));background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:12px;padding:6px;box-shadow:0 18px 46px rgba(0,0,0,.64);display:flex;flex-direction:column;gap:1px}",
      ".oaw3-ag-pop[hidden]{display:none !important}",
      ".oaw3-ag-pop-hd{padding:6px 10px 4px;font:600 11px var(--font);color:var(--muted)}",
      ".oaw3-ag-pop-div{height:1px;background:var(--line);margin:4px 4px}",
      ".oaw3-ag-it{display:flex;align-items:center;gap:9px;width:100%;border:0;background:transparent;color:var(--ink);padding:7px 10px;border-radius:8px;font:500 13px var(--font);text-align:left;cursor:pointer;transition:background .1s}",
      ".oaw3-ag-it:hover{background:var(--hover)}",
      ".oaw3-ag-it.on{background:var(--active)}",
      ".oaw3-ag-it-ic{width:16px;text-align:center;color:var(--muted);font-size:13px;flex:none}",
      ".oaw3-ag-it-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}",
      ".oaw3-ag-it-txt b{font:550 13px/1.2 var(--font);color:var(--ink)}",
      ".oaw3-ag-it-txt small{font:450 11px/1.25 var(--font);color:var(--muted)}",
      ".oaw3-ag-it-chk{color:var(--ink);font-size:12px;flex:none}",
      ".oaw3-go-circle{width:30px;height:30px;border-radius:999px;border:0;background:var(--accent);color:var(--accent-ink,#03101E);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;transition:filter .12s,transform .1s}",
      ".oaw3-go-circle:hover{filter:brightness(1.08)}",
      ".oaw3-go-circle.is-stop{background:var(--surface-2);color:var(--ink);border:1px solid var(--line-strong,var(--line))}",
      ".oaw3-box-bar .oaw3-opt-pop{top:auto !important;bottom:calc(100% + 10px) !important;right:0;left:auto}",
      ".oaw3-att-btn{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:8px;height:32px;padding:0 9px;font-size:12px;font-weight:600;cursor:pointer;flex:none}",
      ".oaw3-att-btn:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-att-bar{max-width:740px;margin:0 auto 6px;display:flex;gap:6px;flex-wrap:wrap}",
      ".oaw3-att-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;border:1px solid var(--line);background:var(--surface-2);font-size:11.5px;color:var(--ink)}",
      ".oaw3-att-pill button{border:0;background:transparent;color:var(--muted);cursor:pointer;padding:0 2px;font-size:12px}",
      ".oaw3-think{margin:0 0 10px;border:1px solid var(--line);border-radius:9px;background:var(--paper);padding:7px 10px;font-size:12.5px;color:var(--muted)}",
      ".oaw3-think summary{cursor:pointer;font-weight:650;color:var(--muted);user-select:none}",
      ".oaw3-think[open] summary{margin-bottom:6px;color:var(--ink)}",
      ".oaw3-code-hd{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;font-size:11px;color:var(--muted)}",
      ".oaw3-code-acts{display:inline-flex;align-items:center;gap:5px;flex:none}",
      ".oaw3-code-cp{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:6px;padding:2px 7px;font-size:10.5px;cursor:pointer}",
      ".oaw3-code-cp:hover{border-color:var(--accent);color:var(--ink)}",
      ".oaw3-code-run{border-color:rgba(56,189,248,.42);color:#38BDF8;background:rgba(56,189,248,.10);font-weight:600}",
      ".oaw3-code-run:hover{border-color:#38BDF8;color:#F0F9FF;background:rgba(56,189,248,.22)}",
      ".oaw3-linux-card{display:flex;flex-direction:column;gap:8px}",
      ".oaw3-linux-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:8px;background:#07080B;border:1px solid rgba(56,189,248,.24);font-family:var(--mono,monospace);font-size:11.5px;color:#E2E8F0}",
      ".oaw3-linux-cmd{color:#38BDF8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}",
      ".oaw3-linux-badges{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}",
      ".oaw3-linux-pill{font-family:var(--mono,monospace);font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:999px;border:1px solid rgba(148,163,184,.28);background:#0C0E13;color:#CBD5E1}",
      ".oaw3-linux-pill.ok{border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.12);color:#38BDF8}",
      ".oaw3-linux-pill.err{border-color:rgba(245,158,11,.48);background:rgba(245,158,11,.12);color:#FBBF24}",
      ".oaw3-linux-pill.priv{border-color:rgba(56,189,248,.38);background:rgba(56,189,248,.10);color:#38BDF8}",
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
      ".oaw3-hood-dot.done{background:var(--ok,#38BDF8)}",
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
      ".oaw3-opt-pop{position:absolute;right:0;bottom:calc(100% + 58px);z-index:60;min-width:270px;max-width:min(320px,calc(100vw - 24px));background:var(--sheet);border:1px solid var(--line-strong,var(--line));border-radius:12px;padding:12px;box-shadow:0 14px 36px rgba(0,0,0,.48);display:flex;flex-direction:column;gap:10px;font-size:12px;color:var(--ink)}",
      ".oaw3-mid.is-empty .oaw3-opt-pop{top:calc(100% + 8px);bottom:auto}",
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
      ".oaw3-tabs{position:relative;z-index:45;height:36px;display:flex;align-items:center;gap:4px;padding:0 8px;border-bottom:1px solid var(--line);background:var(--sheet);flex:none}",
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
      ".oaw3-menu{position:relative;z-index:50}",
      ".oaw3-pop{position:absolute;right:0;top:calc(100% + 5px);z-index:120;background:var(--sheet,#0C0E14);border:1px solid var(--line-strong,#1E222B);border-radius:12px;padding:7px;width:276px;max-height:min(74dvh,540px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:rgba(147,164,181,.32) transparent;box-shadow:0 18px 46px rgba(0,0,0,.68);display:flex;flex-direction:column;gap:2px}",
      ".oaw3-pop[hidden]{display:none !important}",
      ".oaw3-pop-sec{padding:6px 10px 3px;margin-top:4px;border-top:1px solid var(--line,#1E222B);font:700 10px/1.2 var(--mono,monospace);text-transform:uppercase;letter-spacing:.09em;color:var(--muted,#93A4B5)}",
      ".oaw3-pop-sec:first-child{margin-top:0;border-top:0;padding-top:3px}",
      ".oaw3-pop button{border:0;background:transparent;color:var(--ink,#E4E8F0);text-align:left;padding:6px 10px;border-radius:7px;font-size:12.5px;font-weight:550;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".oaw3-pop button:hover{background:var(--surface-2,#181B22);color:var(--accent,#38BDF8)}",
      ".oaw3-frame{width:100%;flex:1;min-height:500px;border:0;background:var(--paper)}",
      ".oaw3-art-wrap{display:flex;flex-direction:column;flex:1;min-height:0;height:100%;background:var(--paper)}",
      ".oaw3-art-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid var(--line);background:var(--sheet);flex:none}",
      ".oaw3-art-meta{display:flex;align-items:center;gap:8px;min-width:0;flex:1}",
      ".oaw3-art-meta b{font-size:13px;font-weight:700;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw3-art-badge{font:600 10.5px var(--mono,monospace);padding:2px 7px;border-radius:999px;border:1px solid var(--accent-line,rgba(56,189,248,.38));background:var(--accent-soft,rgba(56,189,248,.12));color:var(--accent,#38BDF8);flex:none;text-transform:uppercase}",
      ".oaw3-art-acts{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:none}",
      ".oaw3-art-seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--paper)}",
      ".oaw3-art-seg button{border:0;background:transparent;color:var(--muted);padding:4px 9px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".oaw3-art-seg button.on{background:var(--surface-2);color:var(--ink)}",
      ".oaw3-art-body{flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto}",
      ".oaw3-art-src{margin:0;flex:1;padding:14px;background:var(--paper);color:var(--ink);font-family:var(--mono,monospace);font-size:12px;line-height:1.55;overflow:auto;white-space:pre-wrap;word-break:break-word}",
      ".oaw3-persist{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border-top:1px solid var(--accent-line,rgba(56,189,248,.32));background:color-mix(in srgb,var(--sheet) 92%,var(--accent,#38BDF8) 8%);font-size:11.5px;color:var(--ink);flex:none}",
      ".oaw3-persist[hidden]{display:none !important}",
      ".oaw3-persist-txt{min-width:0;flex:1 1 220px;line-height:1.35;color:var(--muted)}",
      ".oaw3-persist-txt b{color:var(--ink);font-weight:650}",
      ".oaw3-persist-acts{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:none}",
      ".oaw3-inst-bd{position:fixed;inset:0;z-index:1200;background:rgba(7,8,11,.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px}",
      ".oaw3-inst-dlg{width:min(760px,100%);max-height:90vh;overflow:auto;background:#0C0E14;border:1px solid #1E222B;border-radius:16px;padding:20px;color:#E4E8F0;box-shadow:0 24px 64px rgba(0,0,0,.72);display:flex;flex-direction:column;gap:14px;font-family:var(--sans,Inter,system-ui,sans-serif)}",
      ".oaw3-inst-hd{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}",
      ".oaw3-inst-hd h2{margin:0;font-size:18px;font-weight:750;color:#E4E8F0;letter-spacing:-.01em}",
      ".oaw3-inst-sub{margin:4px 0 0;font-size:12.5px;color:#93A4B5;line-height:1.45}",
      ".oaw3-inst-x{width:30px;height:30px;border-radius:8px;border:1px solid #1E222B;background:#11141B;color:#E4E8F0;cursor:pointer;font-size:14px;flex:none}",
      ".oaw3-inst-x:hover{border-color:#38BDF8;color:#38BDF8}",
      ".oaw3-inst-tabs{display:flex;gap:8px;flex-wrap:wrap}",
      ".oaw3-inst-tab{flex:1 1 170px;text-align:left;padding:10px 12px;border-radius:10px;border:1px solid #1E222B;background:#11141B;color:#E4E8F0;cursor:pointer;display:flex;flex-direction:column;gap:3px}",
      ".oaw3-inst-tab:hover{border-color:rgba(56,189,248,.45)}",
      ".oaw3-inst-tab.on{border-color:#38BDF8;background:rgba(56,189,248,.12)}",
      ".oaw3-inst-tab b{font-size:13px;font-weight:700;color:#E4E8F0}",
      ".oaw3-inst-tab span{font-size:11px;color:#38BDF8;font-weight:600}",
      ".oaw3-inst-tab small{font-size:11px;color:#93A4B5}",
      ".oaw3-inst-plats{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #1E222B;padding-bottom:10px}",
      ".oaw3-inst-plat{padding:5px 11px;border-radius:8px;border:1px solid #1E222B;background:#07080B;color:#93A4B5;font-size:12px;font-weight:600;cursor:pointer}",
      ".oaw3-inst-plat.on{border-color:#38BDF8;background:#181B22;color:#E4E8F0}",
      ".oaw3-inst-card{background:#07080B;border:1px solid #1E222B;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px}",
      ".oaw3-inst-cmd{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#11141B;border:1px solid #1E222B;border-radius:9px;padding:8px 10px}",
      ".oaw3-inst-cmd code{font-family:var(--mono,'JetBrains Mono',monospace);font-size:12px;color:#E4E8F0;overflow:auto;white-space:pre;flex:1}",
      ".oaw3-inst-links{display:flex;gap:8px;flex-wrap:wrap}",
      ".oaw3-inst-links a{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:8px;border:1px solid #1E222B;background:#11141B;color:#38BDF8;text-decoration:none;font-size:12px;font-weight:600}",
      ".oaw3-inst-links a:hover{border-color:#38BDF8;background:#181B22}",
      ".oaw3-inst-ft{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid #1E222B;font-size:12px;color:#93A4B5}",
      ".oaw3-inst-ft-acts{display:flex;gap:8px;flex-wrap:wrap}",
      ".oaw3-conn-trigger{border-color:rgba(56,189,248,.42) !important;color:#38BDF8 !important;background:rgba(56,189,248,.08) !important;font-weight:650}",
      ".oaw3-conn-trigger:hover{border-color:#38BDF8 !important;background:rgba(56,189,248,.16) !important}",
      ".oaw3-conn-bd{position:fixed;inset:0;z-index:1250;background:rgba(7,8,11,.84);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:16px}",
      ".oaw3-conn-dlg{width:min(820px,100%);max-height:90vh;overflow:auto;background:#0C0E14;border:1px solid #1E222B;border-radius:16px;padding:20px;color:#E4E8F0;box-shadow:0 24px 64px rgba(0,0,0,.76);display:flex;flex-direction:column;gap:14px;font-family:var(--sans,Inter,system-ui,sans-serif)}",
      ".oaw3-conn-tabs{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #1E222B;padding-bottom:10px}",
      ".oaw3-conn-tab{padding:6px 12px;border-radius:8px;border:1px solid #1E222B;background:#07080B;color:#93A4B5;font-size:12px;font-weight:600;cursor:pointer}",
      ".oaw3-conn-tab:hover{border-color:rgba(56,189,248,.45);color:#E4E8F0}",
      ".oaw3-conn-tab.on{border-color:#38BDF8;background:rgba(56,189,248,.12);color:#E4E8F0}",
      ".oaw3-conn-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}",
      "@media(max-width:640px){.oaw3-conn-grid{grid-template-columns:1fr}}",
      ".oaw3-conn-item{background:#07080B;border:1px solid #1E222B;border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}",
      ".oaw3-conn-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}",
      ".oaw3-conn-mono{font-family:var(--mono,'JetBrains Mono',monospace);font-size:11.5px;color:#93A4B5}",
      ".oaw3-conn-badge{font-family:var(--mono,'JetBrains Mono',monospace);font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid rgba(56,189,248,.38);color:#38BDF8;background:rgba(56,189,248,.08)}",
      ".oaw3-conn-badge.gold{border-color:rgba(245,194,107,.45);color:#F5C26B;background:rgba(245,194,107,.08)}",
      ".oaw3-conn-field{display:flex;flex-direction:column;gap:4px}",
      ".oaw3-conn-field label{font-family:var(--mono,'JetBrains Mono',monospace);font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:#93A4B5}",
      ".oaw3-conn-field input,.oaw3-conn-field select,.oaw3-conn-field textarea{width:100%;background:#07080B;color:#E4E8F0;border:1px solid #1E222B;border-radius:8px;padding:8px 10px;font-family:var(--sans,Inter,system-ui,sans-serif);font-size:13px;outline:none}",
      ".oaw3-conn-field textarea{font-family:var(--mono,'JetBrains Mono',monospace);font-size:12px;min-height:112px;resize:vertical}",
      ".oaw3-conn-field input:focus,.oaw3-conn-field select:focus,.oaw3-conn-field textarea:focus{border-color:#38BDF8}",
      ".oaw3-conn-msg{font-size:12px;padding:8px 10px;border-radius:8px;border:1px solid #1E222B;background:#11141B;color:#E4E8F0}",
      ".oaw3-conn-msg.err{border-color:rgba(248,113,113,.45);color:#F87171}",
      ".oaw3-conn-msg.ok{border-color:rgba(56,189,248,.45);color:#38BDF8}",
      ".oaw3-signup-short{display:none}",
      "@media(max-width:1080px){.oaw3-root{grid-template-columns:minmax(0,1fr)}.oaw3-right{position:fixed;inset:0 0 0 auto;width:min(var(--oaw3-rw,460px),100vw);z-index:60;box-shadow:-16px 0 48px rgba(0,0,0,.55)}body.oaw3-dock-wide .oaw3-right{width:100vw !important;left:0 !important}}",
      "@media(max-width:640px){.oaw3-right{width:100vw;bottom:56px}.oaw3-flow{padding:16px 12px}.oaw3-ask{padding:8px 12px 66px}.oaw3-hide-mob{display:none}}",
      "@media(max-width:640px){.oaw3-bar{padding:0 10px;gap:6px}.oaw3-ws-tag{display:none}.oaw3-ws-title{font-size:14px;min-width:66px;overflow:visible;text-overflow:clip}.oaw3-bar .oaw3-btn{padding:5px 9px;font-size:11.5px;white-space:nowrap}.oaw3-bar .oaw3-ib{padding:0 7px;font-size:11.5px}.oaw3-signup-long{display:none}.oaw3-signup-short{display:inline}.oaw3-show-lbl{display:none}.oaw3-opt-pop{left:0;right:auto}}",
      "@media(max-width:440px){.oaw3-bar{padding:0 8px;gap:4px}#oaw3ConnectBtn,.oaw3-bar [data-act='theme'],.oaw3-devdocs-link{display:none !important}.oaw3-ws-title{font-size:13px;min-width:52px}.oaw3-bar .oaw3-btn{padding:4px 8px;font-size:11px}.oaw3-bar .oaw3-ib{padding:0 6px;font-size:11px}}"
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
        var langLower = String(seg.lang || "code").toLowerCase();
        var isChartJson = /^(chart|vega|vegalite|vega-lite|plotly|echarts|chartjs)$/.test(langLower) ||
          (langLower === "json" && /"(?:chart|chartType|datasets|xAxis|yAxis|series)"\s*:/.test(seg.val));
        if (isChartJson) return "";
        var isRunnableLinux = /^(sh|bash|shell|zsh|ash|posix|console|terminal|linux|python|python3|py)$/.test(langLower);
        var runBtnHtml = isRunnableLinux
          ? '<button type="button" class="oaw3-code-cp oaw3-code-run" data-3runlinux="1" data-3lang="' + esc(langLower) + '">Run in awnix</button>'
          : "";
        return '<pre class="oaw3-code"><div class="oaw3-code-hd"><span>' + esc(seg.lang) + '</span><span class="oaw3-code-acts">' + runBtnHtml + '<button type="button" class="oaw3-code-cp" data-3copycode="1">Copy</button></span></div><code>' + esc(seg.val) + '</code></pre>';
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
        var hm = /^(?:\d+[.)]\s+)?#{1,4}\s+(.+)$/.exec(ln);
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

  function parseOsDeepLinkTier() {
    try {
      var uqs = new URLSearchParams((window.location && window.location.search) || "");
      var raw = String(uqs.get("os") || uqs.get("tier") || "").trim().toLowerCase();
      if (raw === "homeos" || raw === "private" || raw === "personal" || raw === "hearth") return "homeos";
      if (raw === "aitheros" || raw === "dev" || raw === "developer") return "aitheros";
      if (raw === "uprizeos" || raw === "uprize" || raw === "work" || raw === "business" || raw === "enterprise" || raw === "company") return "uprizeos";
      if (raw === "fairies" || raw === "swarm" || raw === "spatial") return "fairies";
      var fromRaw = String(uqs.get("from") || "").trim().toLowerCase();
      if (fromRaw === "a30" || fromRaw === "fairies") return "fairies";
    } catch (_) {}
    return "";
  }

  function parseIncomingContextParams() {
    try {
      var uqs = new URLSearchParams((window.location && window.location.search) || "");
      return {
        from: String(uqs.get("from") || "").trim().toLowerCase(),
        q: String(uqs.get("q") || "").trim().slice(0, 500)
      };
    } catch (_) { return { from: "", q: "" }; }
  }

  function buildFairiesExternalUrl(baseUrl) {
    try {
      var u = new URL(baseUrl);
      if (u.protocol !== "https:") return baseUrl;
      if (u.username || u.password) return baseUrl;
      var h = u.hostname.toLowerCase();
      if (h !== "a30.sh" && h !== "www.a30.sh" && h !== "fairies.space" && h !== "www.fairies.space") return baseUrl;
      var curQ = "";
      var qEl = document.getElementById("oaw3Q") || document.getElementById("oaw3GQ");
      if (qEl && typeof qEl.value === "string") curQ = qEl.value.trim();
      if (!curQ) {
        var uqs = new URLSearchParams((window.location && window.location.search) || "");
        curQ = String(uqs.get("q") || "").trim();
      }
      var wsSlug = String(state.slug || "").trim();
      if (wsSlug && wsSlug !== "openaw") u.searchParams.set("workspace", wsSlug);
      if (curQ) u.searchParams.set("q", curQ.slice(0, 500));
      u.searchParams.set("from", "openaw");
      return u.toString();
    } catch (_) { return baseUrl; }
  }

  var TABS_SESSION_KEY = "openaw.3pane_tabs_v1";

  function restoreTabsState() {
    try {
      var raw = sessionStorage.getItem(TABS_SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tabs)) return null;
      var clean = [];
      for (var i = 0; i < parsed.tabs.length; i++) {
        var t = String(parsed.tabs[i] || "").trim();
        if (t && t !== "awcopilot" && t !== "Messenger" && clean.indexOf(t) === -1) clean.push(t);
      }
      if (clean.indexOf("Workspace") === -1) clean.unshift("Workspace");
      var act = String(parsed.activeTab || "Workspace").trim();
      if (!act || clean.indexOf(act) === -1) act = "Workspace";
      return { tabs: clean, activeTab: act, userPickedTab: Boolean(parsed.userPickedTab) };
    } catch (_) { return null; }
  }

  function persistTabsState() {
    try {
      var safeTabs = Array.isArray(state.tabs) ? state.tabs.filter(function (t) { return typeof t === "string" && t && t !== "awcopilot" && t !== "Messenger"; }) : ["Workspace"];
      if (safeTabs.indexOf("Workspace") === -1) safeTabs.unshift("Workspace");
      sessionStorage.setItem(TABS_SESSION_KEY, JSON.stringify({
        tabs: safeTabs,
        activeTab: String(state.activeTab || "Workspace"),
        userPickedTab: Boolean(state.userPickedTab)
      }));
    } catch (_) {}
  }

  var restoredTabs = restoreTabsState();
  var deepLinkOsTier = parseOsDeepLinkTier();
  var incomingCtx = parseIncomingContextParams();

  var state = {
    container: null,
    ctx: null,
    slug: "openaw",
    wsName: "openAW",
    wsTag: "w/openaw",
    mode: "ask", // ask | research
    depth: "quick", // quick | standard | exa
    compute: (function () {
      try {
        var cv = localStorage.getItem("openaw.compute");
        return cv === "local" ? "local" : ((cv === "browser-linux" || cv === "linux-wasm") ? "browser-linux" : "cloud");
      } catch (_) { return "cloud"; }
    })(),
    localNode: null, // verified paired & reachable local PC node, or null
    rightOpen: (function () {
      try {
        if (deepLinkOsTier) return true;
        var qs = new URLSearchParams((window.location && window.location.search) || "");
        if (qs.get("open_ws") === "1") {
          return true;
        }
        return localStorage.getItem("openaw.3pane_dock_pref") === "open";
      } catch (_) { return false; }
    })(),
    rightWidth: (function () { try { var n = parseInt(localStorage.getItem("openaw.3pane_rw") || "0", 10); if (n >= 360 && n <= 1200) return n; return typeof window !== "undefined" ? Math.max(460, Math.min(760, Math.round(window.innerWidth * 0.52))) : 560; } catch (_) { return 560; } })(),
    wide: false,
    menuOpen: false,
    acctMenuOpen: false,
    tabs: (restoredTabs && restoredTabs.tabs) ? restoredTabs.tabs : ["Workspace"],
    tabHistory: [],
    activeTab: deepLinkOsTier ? "Workspace" : ((restoredTabs && restoredTabs.activeTab) ? restoredTabs.activeTab : "Workspace"),
    mountedPanelKey: "",
    userPickedTab: Boolean(deepLinkOsTier || (restoredTabs && restoredTabs.userPickedTab)),
    forceWsOs: Boolean(deepLinkOsTier),
    pendingWsWindow: deepLinkOsTier || "",
    prefillQ: (deepLinkOsTier || incomingCtx.from === "a30" || incomingCtx.from === "fairies") ? incomingCtx.q : "",
    wsHandle: null,
    activeArtifact: null,
    artifacts: [],
    artifactMode: "preview", // preview | source
    hasEphemeralWork: false,
    fleetNodes: [],
    copilotSrc: "",
    linuxSrc: "",
    linuxStatus: "idle", // idle | booting | ready | error
    linuxMeta: null,
    awzealMeta: null,
    linuxWorkspaceSynced: "",
    linuxPendingExecs: {},
    linuxReadyWaiters: [],
    linuxExecSeq: 0,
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
    byoConnectors: [],
    byoLocalConnectors: (function () { try { return JSON.parse(localStorage.getItem("openaw.byo_local_v1") || "[]") || []; } catch (_) { return []; } })(),
    byoPresets: [],
    byoFilter: "all",
    byoAddOpen: false,
    byoPresetId: "ollama-local",
    byoProbingId: "",
    agentCreator: {
      active: false,
      step: "goal",
      bypassNextSubmit: false,
      catalogLoaded: false,
      catalog: null,
      savedAgents: [],
      saving: false,
      notice: "",
      noticeErr: false,
      draft: {
        role_template: "morning-ops",
        name: "Sunny Ops",
        goal: "Summarize my overnight updates, flag anything urgent, and draft quick replies for my 60-second morning review.",
        autonomy_tier: "t1_morning_brief",
        superpowers: ["morning_brief", "servidora_helpdesk", "whisperwell_chat", "daily_reminders"],
        space_slug: "",
        autoSaveAfterLogin: false
      }
    },
    byoNotice: "",
    byoCanManage: false,
    connectorsLoaded: false,
    wsDecisions: [],
    wsAnsweredDecisions: [],
    localDecisions: [],
    decisionsLoaded: false,
    decisionIdx: 0,
    decisionDrawerOpen: false,
    decisionAddOpen: false,
    decisionLocalEnabled: (function () { try { return localStorage.getItem("openaw.local_decisions_v1") !== "0"; } catch (_) { return true; } })(),
    decisionLocalStatus: "idle", // idle | connected | offline
    decisionLocalCount: 0,
    decisionLocalTokenOpen: false,
    decisionNotice: "",
    decisionBusyId: "",
    decisionCanAnswer: false,
    decisionCanManage: false,
    mailboxFolder: "needs_you", // needs_you | inbox | sent | drafts | answered | archived
    mailboxQuery: "",
    mailboxSelectedId: "",
    mailboxComposeOpen: false,
    mailboxComposeTo: "",
    mailboxComposeSubj: "",
    mailboxComposeBody: "",
    wsMailboxInfo: null,
    wsMailCounts: { inbox: 0, unread: 0, sent: 0, drafts: 0, archived: 0, awaiting_awdecide: 0 },
    wsMailMessages: [],
    wsMailLoadedFolder: "",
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
    addMenuOpen: false,
    modeMenuOpen: false,
    hostMenuOpen: false,
    wsMenuOpen: false,
    wsActMenuOpen: false,
    wsFilterQ: "",
    liveTrace: null,
    liveTraceTimer: null,
    streamAbort: null,
    prevTabBeforeMsgr: "Workspace",
    suiteBarOpen: false,
    activeSuiteSurface: "",
    serverQuotaRemaining: null,
    serverQuotaLimit: GUEST_LIMIT,
    serverQuotaLoaded: false,
    serverQuotaLoading: false,
    serverQuotaResetsAt: "",
    serverResearchRemaining: null,
    serverQuotaAuthKey: ""
  };

  var CLIENT_PLACE_RE = /\b(cuba|havana|taiwan|ukraine|kyiv|russia|moscow|china|beijing|iran|tehran|israel|gaza|red sea|hormuz|yemen|venezuela|caracas|north korea|south korea|japan|india|pakistan|syria|lebanon|sudan|panama|nato|black sea|south china sea|persian gulf|caribbean|middle east)\b/i;
  var CLIENT_INTEL_RE = /\b(shadowbroker|aithernet|osint|intel|intelligence|war|warship|navy|naval|airstrike|strike|missile|drone|radar|ads-?b|ais|vessel|satellite|military|conflict|geopolit|sanction|embargo|microsec|threatfeed|stix|ioc|cve-\d{4}-\d+|cve|zero[- ]?day|0day|exploit|vulnerab|malware|ransomware|apt\d*|breach|cyber|ddos|firewall|advisory|espionage|sigint)\b/i;
  var CLIENT_BUILD_RE = /^\s*(?:please\s+)?(?:build|create|make|generate|spin up|deploy)\s+(?:me\s+)?(?:a|an)?\s*(?:live\s+)?(?:interactive\s+)?(?:web\s+)?(?:app|tool|dashboard|tracker|calculator|game|quiz|visualizer|chart|board|planner|kanban|timer|monitor|simulator)\b/i;
  var CLIENT_LINUX_EXPLICIT_RE = /^\s*(?:run in (?:awnix(?:\s*os)?|linux(?:\s*7)?)\s*:?|(?:awnix(?:\s*os)?|linux(?:\s*7)?)\s*:|sh\s*:|bash\s*:|exec\s*:)\s*([\s\S]+)$/i;
  var CLIENT_LINUX_NATURAL_RE = /\b(?:run|execute|test|boot)\b[\s\S]{0,80}\b(?:in|on|inside)\s+(?:the\s+)?(?:browser\s+)?(?:awnix(?:\s*os)?|linux(?:\s*7)?|unkernel|posix\s+shell)\b|\b(?:awnix(?:\s*os)?|posix\s+shell|linux\s*7)\s+(?:sandbox|kernel|wasm|in[\s-]browser)\b/i;

  function extractLinuxCommand(q) {
    var raw = String(q || "").trim();
    var m = CLIENT_LINUX_EXPLICIT_RE.exec(raw);
    if (m && m[1]) return m[1].trim();
    var bt = /`([^`]+)`/.exec(raw);
    if (bt && bt[1]) return bt[1].trim();
    var runIn = /^\s*(?:please\s+)?(?:run|execute|test)\s+(.+?)\s+(?:in|on|inside)\s+(?:the\s+)?(?:browser\s+)?(?:awnix(?:\s*os)?|linux(?:\s*7)?|unkernel|posix\s+shell)\b/i.exec(raw);
    if (runIn && runIn[1]) {
      var cand = runIn[1].trim().replace(/^["']|["']$/g, "");
      if (cand && !/^(?:a|the|some|my|posix|shell|command|script)\b/i.test(cand)) return cand;
    }
    if (state.compute === "browser-linux") return raw;
    return "uname -a && awstatus";
  }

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
    if (state.compute === "browser-linux" || CLIENT_LINUX_EXPLICIT_RE.test(q) || (!hasAtt && CLIENT_LINUX_NATURAL_RE.test(q))) {
      return {
        route: "browser-linux",
        autoRouted: state.compute !== "browser-linux",
        command: extractLinuxCommand(q),
        reason: "Booting awnix Linux 7 (7.3.4+ aarch64 + awzeal WebGPU/WASM) -> executing in-browser -> 0 bytes sent to server"
      };
    }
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
  function resetConversationForWorkspaceSwitch(prevSlug, nextSlug) {
    if (!prevSlug || !nextSlug || prevSlug === nextSlug) return;
    state.activeThreadId = "";
    state.chat = [];
    state.threads = [];
  }
  function writeGuestThreads(arr) {
    try { localStorage.setItem(GUEST_THREADS_KEY, JSON.stringify((arr || []).slice(0, 30))); } catch (_) {}
  }

  var PINNED_THREADS_KEY = "openaw.chat.pinned.v1";
  function readPinnedThreads() {
    try {
      var arr = JSON.parse(localStorage.getItem(PINNED_THREADS_KEY) || "[]");
      return Array.isArray(arr) ? arr.filter(Boolean) : [];
    } catch (_) { return []; }
  }
  function writePinnedThreads(arr) {
    try { localStorage.setItem(PINNED_THREADS_KEY, JSON.stringify((arr || []).slice(0, 60))); } catch (_) {}
  }
  function notifyThreadsChanged() {
    try { window.dispatchEvent(new CustomEvent("openaw:threads-changed")); } catch (_) {}
  }

  async function loadChatThreads() {
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      state.threads = readGuestThreads();
      notifyThreadsChanged();
      return;
    }
    try {
      var scope = "space:" + (state.slug || "openaw");
      var r = await apiJson("/api/os/chat/threads?scope=" + encodeURIComponent(scope));
      if (r.ok && r.data && Array.isArray(r.data.threads)) {
        state.threads = r.data.threads;
        notifyThreadsChanged();
      }
    } catch (_) {}
  }

  function sanitizeSourcesForStorage(list) {
    if (!Array.isArray(list) || !list.length) return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < list.length && out.length < 12; i++) {
      var s = list[i];
      if (typeof s === "string") s = { url: s };
      if (!s || typeof s !== "object") continue;
      var rawUrl = String(s.url || s.href || "").trim();
      if (!/^https?:\/\//i.test(rawUrl)) continue;
      var url = rawUrl.slice(0, 1000);
      if (seen[url]) continue;
      seen[url] = true;
      var domain = String(s.domain || formatDomain(url) || "").trim().slice(0, 120);
      var title = String(s.title || s.name || domain || url).trim().slice(0, 240);
      var snippet = cleanSnippetTextUi(s.snippet || s.description || "").slice(0, 400);
      out.push({ url: url, title: title, domain: domain, snippet: snippet });
    }
    return out;
  }
  function hydrateServerSources(m) {
    if (!m || typeof m !== "object") return [];
    var raw = Array.isArray(m.sources) && m.sources.length ? m.sources : (Array.isArray(m.citations) && m.citations.length ? m.citations : m.sources);
    if (!Array.isArray(raw) && typeof m.sources_json === "string" && m.sources_json.trim()) {
      try { raw = JSON.parse(m.sources_json); } catch (_) { raw = []; }
    }
    return sanitizeSourcesForStorage(raw);
  }
  function readSavedThreadSources(tid) {
    if (!tid) return {};
    try {
      var all = JSON.parse(localStorage.getItem("openaw.thread_sources_v1") || "{}") || {};
      return (all && typeof all[tid] === "object" && all[tid]) ? all[tid] : {};
    } catch (_) { return {}; }
  }
  function writeSavedThreadSources(tid, textKey, srcs) {
    var clean = sanitizeSourcesForStorage(srcs);
    if (!tid || !clean.length) return;
    try {
      var all = JSON.parse(localStorage.getItem("openaw.thread_sources_v1") || "{}") || {};
      if (!all[tid] || typeof all[tid] !== "object") all[tid] = {};
      all[tid][String(textKey || "").slice(0, 80)] = clean.slice(0, 8);
      var keys = Object.keys(all);
      if (keys.length > 40) delete all[keys[0]];
      localStorage.setItem("openaw.thread_sources_v1", JSON.stringify(all));
    } catch (_) {}
  }
  function filterClientSources(list, qStr) {
    if (!Array.isArray(list)) return [];
    var aboutUs = /\b(aitherium|openaw|homeos|home\s+os|aitheros|awnix|awdk|awsh|a30|uprize|fairies|demiurge|occupysaas)\b/i.test(String(qStr || ""));
    return list.filter(function (s) {
      if (!s || typeof s !== "object") return false;
      var u = String(s.url || s.href || "");
      var t = String(s.title || "");
      if (/a30\.sh\/health|\/healthz?|\/metrics|localhost|127\.0\.0\.1/i.test(u)) return false;
      if (/aitherworldmodel|surprise\s+assessment|internal\s+health/i.test(t)) return false;
      if (!aboutUs && /^https?:\/\/(?:[\w-]+\.)?(?:aitherium\.com|openaw\.org|a30\.sh|a30\.run|a30\.report)\b/i.test(u)) return false;
      return true;
    });
  }
  function buildRecentSearchHistory(curQ) {
    var turns = [];
    for (var i = 0; i < state.chat.length; i++) {
      var cm = state.chat[i];
      if (!cm) continue;
      if (cm.me && cm.me !== curQ) turns.push({ role: "user", content: String(cm.me).slice(0, 220) });
      else if (cm.text && !cm.sign && !cm.pairPc) turns.push({ role: "assistant", content: String(cm.text).slice(0, 260) });
    }
    return turns.slice(-6);
  }

  async function openChatThread(tid) {
    if (!tid) return;
    var ctx = state.ctx || {};
    state.activeThreadId = tid;
    state.historyOpen = false;
    state.attachments = [];
    if (!ctx.signedIn) {
      var gt = readGuestThreads().find(function (t) { return t.id === tid; });
      if (gt && Array.isArray(gt.messages)) {
        state.chat = gt.messages.slice();
        if (gt.workspace) {
          state.wsScoped = true;
          state.slug = gt.workspace;
          state.wsName = gt.workspace_name || gt.workspace;
          state.wsTag = gt.workspace_tag || ("w/" + gt.workspace);
        } else if (gt.workspace === "") {
          state.wsScoped = false;
        }
      }
      draw();
      notifyThreadsChanged();
      return;
    }
    try {
      var r = await apiJson("/api/os/chat/threads/" + encodeURIComponent(tid));
      var savedSrcMap = readSavedThreadSources(tid);
      if (r.ok && r.data && Array.isArray(r.data.messages)) {
        state.chat = r.data.messages.map(function (m) {
          if (m.role === "user") return { me: m.content };
          var key = String(m.content || "").trim().slice(0, 80);
          var serverSrcs = hydrateServerSources(m);
          var srcs = serverSrcs.length ? serverSrcs : sanitizeSourcesForStorage(savedSrcMap[key] || []);
          return { text: m.content, meta: m.model || "", sources: srcs };
        });
      }
    } catch (_) {}
    draw();
    notifyThreadsChanged();
  }

  async function persistTurnToThread(userText, asstObj) {
    var ctx = state.ctx || {};
    var asstText = String((asstObj && asstObj.text) || "").trim();
    var asstModel = String((asstObj && asstObj.meta) || "").trim();
    if (!userText) return;
    var curWsSlug = state.wsScoped === false ? "" : (state.slug || "openaw");
    var curWsName = state.wsScoped === false ? "" : (state.wsName || curWsSlug);
    var curWsTag = state.wsScoped === false ? "" : (state.wsTag || ("w/" + curWsSlug));
    if (!ctx.signedIn) {
      var list = readGuestThreads();
      var tid = state.activeThreadId || ("g_" + Date.now().toString(36));
      state.activeThreadId = tid;
      var existing = list.find(function (t) { return t.id === tid; });
      if (!existing) {
        existing = {
          id: tid,
          title: userText.slice(0, 60),
          workspace: curWsSlug,
          workspace_name: curWsName,
          workspace_tag: curWsTag,
          updated_at: new Date().toISOString(),
          messages: []
        };
        list.unshift(existing);
      } else {
        existing.updated_at = new Date().toISOString();
        if (curWsSlug) {
          existing.workspace = curWsSlug;
          existing.workspace_name = curWsName;
          existing.workspace_tag = curWsTag;
        }
      }
      existing.messages = state.chat.slice(-40);
      writeGuestThreads(list);
      state.threads = list;
      notifyThreadsChanged();
      return;
    }
    try {
      var scope = "space:" + (curWsSlug || "openaw");
      if (!state.activeThreadId) {
        var cr = await apiJson("/api/os/chat/threads", {
          method: "POST",
          body: JSON.stringify({ scope: scope, title: userText.slice(0, 60) })
        });
        if (cr.ok && cr.data && cr.data.thread && cr.data.thread.id) {
          state.activeThreadId = cr.data.thread.id;
          cr.data.thread.workspace = curWsSlug;
          cr.data.thread.workspace_name = curWsName;
          cr.data.thread.workspace_tag = curWsTag;
          state.threads.unshift(cr.data.thread);
        }
      }
      if (state.activeThreadId) {
        var cleanSources = sanitizeSourcesForStorage(asstObj && asstObj.sources);
        if (cleanSources.length) {
          writeSavedThreadSources(state.activeThreadId, asstText, cleanSources);
        }
        await apiJson("/api/os/chat/threads/" + encodeURIComponent(state.activeThreadId) + "/messages", {
          method: "POST",
          body: JSON.stringify({
            content: userText,
            store_only: true,
            assistant_content: asstText,
            model: asstModel,
            sources: cleanSources
          })
        });
      }
      notifyThreadsChanged();
    } catch (_) {}
  }

  async function deleteChatThread(tid) {
    if (!tid) return;
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      if (!window.confirm("Delete this conversation? This also removes its assistant history and cannot be undone.")) return;
    }
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      var next = readGuestThreads().filter(function (t) { return t.id !== tid; });
      writeGuestThreads(next);
      state.threads = next;
    } else {
      await apiJson("/api/os/chat/threads/" + encodeURIComponent(tid), { method: "DELETE" });
      state.threads = state.threads.filter(function (t) { return t.id !== tid; });
    }
    writePinnedThreads(readPinnedThreads().filter(function (p) { return p !== tid; }));
    if (state.activeThreadId === tid) {
      state.activeThreadId = "";
      state.chat = [];
    }
    draw();
    notifyThreadsChanged();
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

  function getByoSessionSecrets() {
    try { return JSON.parse(sessionStorage.getItem("openaw.byo_secrets_v1") || "{}") || {}; } catch (_) { return {}; }
  }
  function setByoSessionSecret(connId, secretVal) {
    if (!connId) return;
    try {
      var cur = getByoSessionSecrets();
      if (secretVal) cur[connId] = String(secretVal).trim();
      else delete cur[connId];
      sessionStorage.setItem("openaw.byo_secrets_v1", JSON.stringify(cur));
    } catch (_) {}
  }
  function saveByoLocalConnectors() {
    try { localStorage.setItem("openaw.byo_local_v1", JSON.stringify(state.byoLocalConnectors || [])); } catch (_) {}
  }
  function allByoConnectors() {
    var seen = {};
    var out = [];
    (state.byoConnectors || []).forEach(function (c) {
      if (c && c.id && !seen[c.id]) { seen[c.id] = true; out.push(c); }
    });
    (state.byoLocalConnectors || []).forEach(function (c) {
      if (c && c.id && !seen[c.id]) { seen[c.id] = true; out.push(c); }
    });
    return out;
  }

  function getLocalHarnessToken() {
    try { return String(sessionStorage.getItem("openaw.local_harness_tok_v1") || "").trim(); } catch (_) { return ""; }
  }
  function setLocalHarnessToken(tok) {
    try {
      var clean = String(tok || "").trim();
      if (clean) sessionStorage.setItem("openaw.local_harness_tok_v1", clean);
      else sessionStorage.removeItem("openaw.local_harness_tok_v1");
    } catch (_) {}
  }
  function getLocalSnoozedMap() {
    try {
      var raw = JSON.parse(sessionStorage.getItem("openaw.local_dec_snooze_v1") || "{}") || {};
      var now = Date.now();
      var out = {};
      Object.keys(raw).forEach(function (k) { if (Number(raw[k]) > now) out[k] = Number(raw[k]); });
      return out;
    } catch (_) { return {}; }
  }
  function snoozeLocalDecisionId(cid, minutes) {
    if (!cid) return;
    try {
      var cur = getLocalSnoozedMap();
      cur[cid] = Date.now() + Math.max(1, Number(minutes) || 15) * 60000;
      sessionStorage.setItem("openaw.local_dec_snooze_v1", JSON.stringify(cur));
    } catch (_) {}
  }
  function normalizeDecisionCard(raw, originTag) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || raw.card_id || raw.cardId || "").trim();
    var title = String(raw.title || raw.summary || "").trim();
    if (!id && !title) return null;
    var srcObj = raw.source && typeof raw.source === "object" ? raw.source : null;
    var src = typeof raw.source === "string"
      ? raw.source
      : String((srcObj && (srcObj.surface || srcObj.agent || srcObj.host)) || (originTag === "local" ? "awdesk" : "workspace"));
    var host = String(raw.host || (srcObj && (srcObj.host || srcObj.node)) || "").trim();
    var agent = String(raw.agent || (srcObj && srcObj.agent) || "aither").trim();
    var prio = String(raw.priority || raw.urgency || (raw.urgent ? "high" : "normal")).toLowerCase();
    return {
      id: id || ("card-" + title.slice(0, 12)),
      title: title || "Decision Waiting",
      summary: String(raw.summary || raw.description || title || "").trim(),
      detail: String(raw.detail || "").trim(),
      facts: Array.isArray(raw.facts) ? raw.facts.filter(Boolean).slice(0, 10) : [],
      options: Array.isArray(raw.options) ? raw.options.filter(Boolean).slice(0, 8) : [],
      agent: agent,
      source: src,
      host: host,
      priority: prio,
      urgent: prio === "critical" || prio === "urgent" || prio === "high",
      origin: originTag || raw.origin || "workspace"
    };
  }
  function allOpenDecisions() {
    var snoozed = getLocalSnoozedMap();
    var seen = {};
    var out = [];
    (state.wsDecisions || []).forEach(function (c) {
      var n = normalizeDecisionCard(c, "workspace");
      if (n && !seen[n.id]) { seen[n.id] = true; out.push(n); }
    });
    if (state.decisionLocalEnabled) {
      (state.localDecisions || []).forEach(function (c) {
        var n = normalizeDecisionCard(c, "local");
        if (n && !seen[n.id] && !snoozed[n.id]) { seen[n.id] = true; out.push(n); }
      });
    }
    var rank = { critical: 0, urgent: 1, high: 2, normal: 3, low: 4 };
    out.sort(function (a, b) {
      var ra = rank[a.priority] != null ? rank[a.priority] : 3;
      var rb = rank[b.priority] != null ? rank[b.priority] : 3;
      return ra - rb;
    });
    return out;
  }

  async function probeLocalDeskDecisions() {
    if (!state.decisionLocalEnabled) {
      state.localDecisions = [];
      state.decisionLocalStatus = "idle";
      state.decisionLocalCount = 0;
      return;
    }
    var got = null;
    var tok = getLocalHarnessToken();
    try {
      var ctl = typeof AbortController === "function" ? new AbortController() : null;
      var tid = ctl ? setTimeout(function () { ctl.abort(); }, 2200) : null;
      var r = await fetch("http://127.0.0.1:47931/decisions", {
        headers: { Accept: "application/json" },
        signal: ctl ? ctl.signal : undefined
      });
      if (tid) clearTimeout(tid);
      if (r && r.ok) {
        var d = await r.json();
        got = Array.isArray(d && d.decisions) ? d.decisions : (Array.isArray(d) ? d : []);
      }
    } catch (_) {}
    if (!got && tok) {
      try {
        var ctl2 = typeof AbortController === "function" ? new AbortController() : null;
        var tid2 = ctl2 ? setTimeout(function () { ctl2.abort(); }, 2200) : null;
        var r2 = await fetch("http://127.0.0.1:8362/decisions", {
          headers: { Accept: "application/json", Authorization: "Bearer " + tok },
          signal: ctl2 ? ctl2.signal : undefined
        });
        if (tid2) clearTimeout(tid2);
        if (r2 && r2.ok) {
          var d2 = await r2.json();
          got = Array.isArray(d2 && d2.decisions) ? d2.decisions : (Array.isArray(d2) ? d2 : []);
        }
      } catch (_) {}
    }
    if (Array.isArray(got)) {
      state.localDecisions = got.map(function (c) { return normalizeDecisionCard(c, "local"); }).filter(Boolean);
      state.decisionLocalStatus = "connected";
      state.decisionLocalCount = state.localDecisions.length;
    } else {
      state.localDecisions = [];
      state.decisionLocalStatus = "offline";
      state.decisionLocalCount = 0;
    }
  }

  async function loadDecisionsData(opts) {
    var o = opts || {};
    var ctx = state.ctx || {};
    var slug = encodeURIComponent(state.slug || "openaw");
    var folder = state.mailboxFolder || "needs_you";
    var mailFolder = (folder === "inbox" || folder === "sent" || folder === "drafts" || folder === "archived")
      ? folder
      : "approval";
    var tasks = [apiJson("/api/workspaces/" + slug + "/decisions")];
    if (o.probeLocal) tasks.push(probeLocalDeskDecisions());
    else tasks.push(Promise.resolve());
    if (ctx.signedIn) {
      tasks.push(apiJson("/api/workspaces/" + slug + "/mail/overview?folder=" + encodeURIComponent(mailFolder)));
    }
    var res = await Promise.allSettled(tasks);
    if (res[0].status === "fulfilled" && res[0].value.ok && res[0].value.data) {
      var dd = res[0].value.data;
      state.wsDecisions = Array.isArray(dd.decisions) ? dd.decisions : [];
      state.wsAnsweredDecisions = Array.isArray(dd.recent_answered) ? dd.recent_answered : [];
      state.decisionCanAnswer = Boolean(dd.can_answer);
      state.decisionCanManage = Boolean(dd.can_manage);
    }
    if (res[2] && res[2].status === "fulfilled" && res[2].value.ok && res[2].value.data) {
      var md = res[2].value.data;
      state.wsMailboxInfo = md.mailbox || null;
      state.wsMailCounts = md.counts || state.wsMailCounts;
      state.wsMailMessages = Array.isArray(md.messages) ? md.messages : [];
      state.wsMailLoadedFolder = mailFolder;
    }
    state.decisionsLoaded = true;
    var all = allOpenDecisions();
    if (state.decisionIdx >= all.length) state.decisionIdx = Math.max(0, all.length - 1);
    draw();
  }

  async function sendWorkspaceMailCompose(dockEl, asDraft) {
    if (!dockEl) return;
    var toEl = dockEl.querySelector("#oaw3MbTo");
    var subEl = dockEl.querySelector("#oaw3MbSubj");
    var bodyEl = dockEl.querySelector("#oaw3MbBody");
    var toVal = toEl ? toEl.value.trim() : "";
    var subjVal = subEl ? subEl.value.trim() : "";
    var bodyVal = bodyEl ? bodyEl.value.trim() : "";
    if (!toVal || !subjVal || !bodyVal) {
      state.decisionNotice = "Enter To, Subject, and Message body first.";
      drawDock();
      return;
    }
    var slug = encodeURIComponent(state.slug || "openaw");
    var r = await apiJson("/api/workspaces/" + slug + "/mail/messages", {
      method: "POST",
      body: JSON.stringify({ to: toVal, subject: subjVal, body_text: bodyVal, draft: Boolean(asDraft) })
    });
    if (r.ok) {
      state.mailboxComposeOpen = false;
      state.mailboxComposeTo = "";
      state.mailboxComposeSubj = "";
      state.mailboxComposeBody = "";
      state.decisionNotice = asDraft ? "Saved draft to Mailbox." : ("Sent email to " + toVal + ".");
      loadDecisionsData({ probeLocal: false });
    } else {
      state.decisionNotice = (r.data && r.data.error && r.data.error.message) || ("Mail send failed (HTTP " + r.status + ").");
      drawDock();
    }
  }

  async function runWorkspaceMailAction(msgId, action, patchBody) {
    if (!msgId) return;
    var slug = encodeURIComponent(state.slug || "openaw");
    var r;
    if (action === "approve") {
      r = await apiJson("/api/workspaces/" + slug + "/mail/messages/" + encodeURIComponent(msgId) + "/approve", { method: "POST", body: "{}" });
    } else if (action === "to-task") {
      r = await apiJson("/api/workspaces/" + slug + "/mail/messages/" + encodeURIComponent(msgId) + "/to-task", { method: "POST", body: "{}" });
    } else if (action === "patch") {
      r = await apiJson("/api/workspaces/" + slug + "/mail/messages/" + encodeURIComponent(msgId), { method: "PATCH", body: JSON.stringify(patchBody || {}) });
    }
    if (r && r.ok) {
      state.decisionNotice = action === "approve"
        ? "Approved & dispatched outbound email."
        : (action === "to-task" ? ("Created workspace task " + ((r.data && r.data.task_id) || "") + ".") : "Updated mail message.");
      loadDecisionsData({ probeLocal: false });
    } else if (r) {
      state.decisionNotice = (r.data && r.data.error && r.data.error.message) || ("Mail action failed (HTTP " + r.status + ").");
      drawDock();
    }
  }

  async function answerWorkspaceOrLocalDecision(cardId, optKey, optLabel, note) {
    var cards = allOpenDecisions();
    var card = cards.find(function (c) { return c.id === cardId; });
    if (!card) return;
    state.decisionBusyId = cardId;
    state.decisionNotice = "";
    drawDock();
    try {
      if (card.origin === "local") {
        var tok = getLocalHarnessToken();
        if (!tok) {
          state.decisionLocalTokenOpen = true;
          state.decisionNotice = "Add your local harness token (~/.aither/harness_token, kept only in this browser tab) to answer local machine cards from openAW, or click Fix with Aither.";
          state.decisionBusyId = "";
          drawDock();
          return;
        }
        var lr = await fetch("http://127.0.0.1:8362/decisions/" + encodeURIComponent(card.id) + "/answer", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
          body: JSON.stringify({ key: optKey || "approve", choice: optKey || "approve", note: note || "" })
        });
        if (lr && lr.ok) {
          state.localDecisions = (state.localDecisions || []).filter(function (c) { return c.id !== card.id; });
          state.decisionLocalCount = state.localDecisions.length;
          state.decisionNotice = "Answered local card " + card.id + " (" + (optLabel || optKey) + ") — 0 bytes sent to cloud.";
        } else {
          state.decisionNotice = "Local harness :8362 returned HTTP " + (lr ? lr.status : "ERR") + " — verify harness_token or answer in awdesk.";
        }
      } else {
        var slug = encodeURIComponent(state.slug || "openaw");
        var r = await apiJson("/api/workspaces/" + slug + "/decisions/" + encodeURIComponent(card.id) + "/answer", {
          method: "POST",
          body: JSON.stringify({ key: optKey || "", label: optLabel || "", note: note || "" })
        });
        if (r.ok) {
          state.wsDecisions = (state.wsDecisions || []).filter(function (c) { return (c.id || c.card_id) !== card.id; });
          state.decisionNotice = "Submitted '" + (optLabel || optKey || "reply") + "' for " + card.id + ".";
        } else {
          state.decisionNotice = (r.data && r.data.error && r.data.error.message) || ("Could not submit answer (HTTP " + r.status + ").");
        }
      }
      var rem = allOpenDecisions();
      if (state.decisionIdx >= rem.length) state.decisionIdx = Math.max(0, rem.length - 1);
    } catch (err) {
      state.decisionNotice = (err && err.message) || "Failed to submit decision.";
    }
    state.decisionBusyId = "";
    draw();
  }

  async function snoozeDecisionById(cardId, minutes) {
    var cards = allOpenDecisions();
    var card = cards.find(function (c) { return c.id === cardId; });
    if (!card) return;
    if (card.origin === "local") {
      snoozeLocalDecisionId(card.id, minutes || 15);
      state.decisionNotice = "Snoozed " + card.id + " for " + (minutes || 15) + "m in this tab.";
    } else {
      var slug = encodeURIComponent(state.slug || "openaw");
      var r = await apiJson("/api/workspaces/" + slug + "/decisions/" + encodeURIComponent(card.id) + "/snooze", {
        method: "POST",
        body: JSON.stringify({ minutes: minutes || 15 })
      });
      if (r.ok) {
        state.wsDecisions = (state.wsDecisions || []).filter(function (c) { return (c.id || c.card_id) !== card.id; });
        state.decisionNotice = "Snoozed " + card.id + " for " + (minutes || 15) + "m.";
      }
    }
    var rem = allOpenDecisions();
    if (state.decisionIdx >= rem.length) state.decisionIdx = Math.max(0, rem.length - 1);
    draw();
  }

  function triggerDecisionActionInWorkspace(card, directive, modeOverride) {
    var ctx = state.ctx || {};
    var factsTxt = (card.facts || []).slice(0, 6).map(function (f) { return "- " + String(f); }).join("\n");
    var optsTxt = (card.options || []).map(function (o) { return (o.key || "") + ": " + (o.label || ""); }).join(" | ");
    var prompt = [
      "[Decision Card " + card.id + (card.host ? " · " + card.host : "") + " · " + (card.source || card.origin) + "]",
      "Title: " + card.title,
      card.summary && card.summary !== card.title ? ("Summary: " + card.summary) : "",
      factsTxt ? ("Facts:\n" + factsTxt) : "",
      optsTxt ? ("Options: " + optsTxt) : "",
      "",
      directive || "Diagnose this decision card, recommend the best option, and give concrete fix steps."
    ].filter(Boolean).join("\n");
    state.mode = modeOverride || (ctx.signedIn ? "agent" : "ask");
    state.decisionNotice = "Dispatched " + card.id + " into workspace " + (state.mode === "agent" ? "Agent Mode" : "Ask") + ".";
    draw();
    submitQuestion(prompt);
  }

  async function saveNewWorkspaceDecision(dockEl) {
    if (!dockEl) return;
    var titleEl = dockEl.querySelector("#oaw3DecNewTitle");
    var sumEl = dockEl.querySelector("#oaw3DecNewSummary");
    var prioEl = dockEl.querySelector("#oaw3DecNewPrio");
    var optsEl = dockEl.querySelector("#oaw3DecNewOpts");
    var title = titleEl ? titleEl.value.trim() : "";
    if (!title) {
      state.decisionNotice = "Enter a decision title first.";
      drawDock();
      return;
    }
    var rawOpts = (optsEl ? optsEl.value : "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var options = (rawOpts.length ? rawOpts : ["Approve", "Deny"]).map(function (lbl, idx) {
      return { key: lbl.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || ("opt_" + idx), label: lbl, recommended: idx === 0 };
    });
    var slug = encodeURIComponent(state.slug || "openaw");
    var r = await apiJson("/api/workspaces/" + slug + "/decisions", {
      method: "POST",
      body: JSON.stringify({
        title: title,
        summary: (sumEl && sumEl.value.trim()) || title,
        priority: (prioEl && prioEl.value) || "normal",
        options: options,
        source: "openaw-workspace"
      })
    });
    if (r.ok && r.data && r.data.decision) {
      state.wsDecisions = [r.data.decision].concat(state.wsDecisions || []);
      state.decisionAddOpen = false;
      state.decisionIdx = 0;
      state.decisionNotice = "Created Decision Card " + r.data.decision.id + ".";
      draw();
    } else {
      state.decisionNotice = (r.data && r.data.error && r.data.error.message) || ("Could not create card (HTTP " + r.status + ").");
      drawDock();
    }
  }

  async function loadConnectorsData() {
    var ctx = state.ctx || {};
    var slug = encodeURIComponent(state.slug || "openaw");
    var reqs = [apiJson("/api/plugins"), apiJson("/api/connectors/presets")];
    if (ctx.signedIn) {
      reqs.push(apiJson("/api/projects/" + slug + "/plugins"));
      reqs.push(apiJson("/api/workspaces/" + slug + "/control-plane"));
      reqs.push(apiJson("/api/workspaces/" + slug + "/connectors"));
    }
    var res = await Promise.allSettled(reqs);
    if (res[0].status === "fulfilled" && res[0].value.ok && res[0].value.data) {
      var d = res[0].value.data;
      state.connectorsCatalog = Array.isArray(d.plugins) ? d.plugins : (Array.isArray(d.connectors) ? d.connectors : []);
    }
    if (res[1] && res[1].status === "fulfilled" && res[1].value.ok && res[1].value.data && Array.isArray(res[1].value.data.presets)) {
      state.byoPresets = res[1].value.data.presets;
    }
    var pMap = {};
    if (res[2] && res[2].status === "fulfilled" && res[2].value.ok && res[2].value.data) {
      var inst = res[2].value.data.plugins || res[2].value.data.installed || [];
      inst.forEach(function (p) {
        var pid = String(p.plugin_id || p.id || p.slug || "").toLowerCase();
        if (pid) pMap[pid] = true;
      });
    }
    if (res[3] && res[3].status === "fulfilled" && res[3].value.ok && res[3].value.data) {
      var mcps = res[3].value.data.mcp_servers || [];
      if (Array.isArray(mcps)) state.workspaceMcpServers = mcps;
    }
    if (res[4] && res[4].status === "fulfilled" && res[4].value.ok && res[4].value.data) {
      state.byoConnectors = Array.isArray(res[4].value.data.connectors) ? res[4].value.data.connectors : [];
      state.byoCanManage = Boolean(res[4].value.data.can_manage);
    }
    state.installedPlugins = pMap;
    state.connectorsLoaded = true;
    draw();
  }

  async function probeByoConnector(connId) {
    var item = allByoConnectors().find(function (c) { return c.id === connId; });
    if (!item) return;
    state.byoProbingId = connId;
    state.byoNotice = "";
    drawDock();
    try {
      if (item.connection_mode === "browser_local") {
        var t0 = Date.now();
        var base = String(item.endpoint_url || "").replace(/\/+$/, "");
        var probeUrl = item.kind === "llm"
          ? (/\/v1$/i.test(base) ? base + "/models" : base + "/v1/models")
          : base;
        var pr = await fetch(probeUrl, { method: item.kind === "mcp" ? "POST" : "GET", headers: item.kind === "mcp" ? { "Content-Type": "application/json" } : { "Accept": "application/json" }, body: item.kind === "mcp" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) : undefined });
        var pd = await pr.json().catch(function () { return null; });
        var ms = Date.now() - t0;
        var models = pd && Array.isArray(pd.data) ? pd.data.map(function (m) { return m.id || m.name; }).filter(Boolean).slice(0, 12) : [];
        var tools = pd && pd.result && Array.isArray(pd.result.tools) ? pd.result.tools : [];
        item.last_probe_ok = pr.ok;
        item.last_probe_ms = ms;
        item.discovered = models.length ? { models: models } : (tools.length ? { tool_count: tools.length } : {});
        item.last_probe_note = pr.ok
          ? ("Direct browser probe OK (" + ms + " ms)" + (models.length ? (" · " + models.length + " model(s): " + models.slice(0, 3).join(", ")) : tools.length ? (" · " + tools.length + " tool(s)") : ""))
          : ("HTTP " + pr.status + " from local endpoint");
        if (!item.model_or_resource && models.length) item.model_or_resource = models[0];
        saveByoLocalConnectors();
      } else {
        var slug = encodeURIComponent(state.slug || "openaw");
        var eph = getByoSessionSecrets()[connId] || "";
        var hdrs = eph ? { "X-BYO-Secret": eph } : {};
        var r = await apiJson("/api/workspaces/" + slug + "/connectors/" + encodeURIComponent(connId) + "/probe", { method: "POST", headers: hdrs });
        if (r.ok && r.data && r.data.probe) {
          var pb = r.data.probe;
          state.byoConnectors = (state.byoConnectors || []).map(function (c) {
            if (c.id !== connId) return c;
            return Object.assign({}, c, {
              last_probe_ok: Boolean(pb.reachable),
              last_probe_note: pb.note || "",
              last_probe_ms: pb.latency_ms || 0,
              discovered: pb.discovered || {}
            });
          });
        } else {
          state.byoNotice = (r.data && r.data.error && r.data.error.message) || ("Probe failed (HTTP " + r.status + ")");
        }
      }
    } catch (err) {
      if (item.connection_mode === "browser_local") {
        item.last_probe_ok = false;
        item.last_probe_note = "Unreachable from browser. For Ollama, start with OLLAMA_ORIGINS=https://www.openaw.org ollama serve.";
        saveByoLocalConnectors();
      } else {
        state.byoNotice = (err && err.message) || "Probe error";
      }
    }
    state.byoProbingId = "";
    draw();
  }

  async function toggleByoConnector(connId) {
    var item = allByoConnectors().find(function (c) { return c.id === connId; });
    if (!item) return;
    var nextOn = !item.enabled;
    if (item._browserOnlyRecord) {
      item.enabled = nextOn;
      saveByoLocalConnectors();
      draw();
      return;
    }
    var slug = encodeURIComponent(state.slug || "openaw");
    var r = await apiJson("/api/workspaces/" + slug + "/connectors/" + encodeURIComponent(connId), {
      method: "PATCH",
      body: JSON.stringify({ enabled: nextOn })
    });
    if (r.ok && r.data && r.data.connector) {
      state.byoConnectors = (state.byoConnectors || []).map(function (c) { return c.id === connId ? r.data.connector : c; });
      draw();
    }
  }

  async function deleteByoConnector(connId) {
    setByoSessionSecret(connId, "");
    var isLocal = (state.byoLocalConnectors || []).some(function (c) { return c.id === connId; });
    if (isLocal) {
      state.byoLocalConnectors = (state.byoLocalConnectors || []).filter(function (c) { return c.id !== connId; });
      saveByoLocalConnectors();
      if (state.chatModel === "byo:" + connId) state.chatModel = "aither-auto";
      draw();
      return;
    }
    var slug = encodeURIComponent(state.slug || "openaw");
    var r = await apiJson("/api/workspaces/" + slug + "/connectors/" + encodeURIComponent(connId), { method: "DELETE" });
    if (r.ok) {
      state.byoConnectors = (state.byoConnectors || []).filter(function (c) { return c.id !== connId; });
      if (state.chatModel === "byo:" + connId) state.chatModel = "aither-auto";
      draw();
    }
  }

  async function saveNewByoConnector(dockEl) {
    var qEl = function (id) { return (dockEl || document).querySelector("#" + id); };
    var kind = (qEl("oaw3ByoKind") && qEl("oaw3ByoKind").value) || "llm";
    var mode = (qEl("oaw3ByoMode") && qEl("oaw3ByoMode").value) || "browser_local";
    var adapter = (qEl("oaw3ByoAdapter") && qEl("oaw3ByoAdapter").value) || "ollama_local";
    var name = String((qEl("oaw3ByoName") && qEl("oaw3ByoName").value) || "").trim();
    var endpoint = String((qEl("oaw3ByoUrl") && qEl("oaw3ByoUrl").value) || "").trim();
    var resource = String((qEl("oaw3ByoRes") && qEl("oaw3ByoRes").value) || "").trim();
    var authType = (qEl("oaw3ByoAuth") && qEl("oaw3ByoAuth").value) || "none";
    var storage = (qEl("oaw3ByoStorage") && qEl("oaw3ByoStorage").value) || (mode === "browser_local" ? "browser_only" : "encrypted_vault");
    var secret = String((qEl("oaw3ByoSecret") && qEl("oaw3ByoSecret").value) || "").trim();
    var readOnly = !(qEl("oaw3ByoRo") && !qEl("oaw3ByoRo").checked);
    if (!name || !endpoint) {
      state.byoNotice = "Enter both a Name and Endpoint URL.";
      drawDock();
      return;
    }
    var ctx = state.ctx || {};
    if (mode === "browser_local" || !ctx.signedIn || !state.byoCanManage) {
      if (mode !== "browser_local" && !ctx.signedIn) {
        state.byoNotice = "Sign in to save remote HTTPS Workspace connectors (or switch to Direct Browser 127.0.0.1 for zero-signup local use).";
        drawDock();
        return;
      }
      if (mode === "browser_local" && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(endpoint)) {
        state.byoNotice = "Direct Browser mode requires http://127.0.0.1 or http://localhost.";
        drawDock();
        return;
      }
      var localId = "conn_loc_" + Date.now().toString(36);
      var rec = {
        id: localId,
        _browserOnlyRecord: true,
        kind: kind,
        adapter: adapter,
        connection_mode: mode,
        name: name,
        endpoint_url: endpoint,
        model_or_resource: resource,
        auth_type: authType,
        secret_storage: secret ? "browser_only" : "none",
        has_secret: Boolean(secret),
        secret_hint: secret ? ("••••" + secret.slice(-4)) : "",
        read_only: readOnly,
        enabled: true,
        last_probe_ok: null,
        last_probe_note: "Saved locally in browser (0 bytes stored on openAW servers)."
      };
      if (secret) setByoSessionSecret(localId, secret);
      state.byoLocalConnectors = [rec].concat(state.byoLocalConnectors || []);
      saveByoLocalConnectors();
      if (kind === "llm") {
        state.chatModel = "byo:" + localId;
        try { localStorage.setItem("openaw.chat_model", state.chatModel); } catch (_) {}
      }
      state.byoAddOpen = false;
      state.byoNotice = "Connected " + name + " locally in your browser.";
      draw();
      probeByoConnector(localId);
      return;
    }

    var slug = encodeURIComponent(state.slug || "openaw");
    var payload = {
      kind: kind,
      adapter: adapter,
      connection_mode: mode,
      name: name,
      endpoint_url: endpoint,
      model_or_resource: resource,
      auth_type: authType,
      secret_storage: storage,
      read_only: readOnly,
      enabled: true
    };
    if (secret && storage === "encrypted_vault") payload.secret = secret;
    var r = await apiJson("/api/workspaces/" + slug + "/connectors", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (r.ok && r.data && r.data.connector) {
      var saved = r.data.connector;
      if (secret && storage === "browser_only") setByoSessionSecret(saved.id, secret);
      state.byoConnectors = [saved].concat(state.byoConnectors || []);
      if (kind === "llm") {
        state.chatModel = "byo:" + saved.id;
        try { localStorage.setItem("openaw.chat_model", state.chatModel); } catch (_) {}
      }
      state.byoAddOpen = false;
      state.byoNotice = "Connected " + saved.name + " (" + (storage === "browser_only" ? "zero-storage key in browser tab" : "AES-256-GCM vault") + ").";
      draw();
      probeByoConnector(saved.id);
    } else {
      state.byoNotice = (r.data && r.data.error && r.data.error.message) || ("Could not save connector (HTTP " + r.status + ").");
      drawDock();
    }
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

  function extractServerRemaining(obj) {
    if (!obj || typeof obj !== "object") return null;
    if (obj.ask && typeof obj.ask === "object" && typeof obj.ask.remaining === "number" && isFinite(obj.ask.remaining)) {
      return Math.max(0, Math.floor(obj.ask.remaining));
    }
    if (typeof obj.remaining === "number" && isFinite(obj.remaining)) {
      return Math.max(0, Math.floor(obj.remaining));
    }
    if (typeof obj.limit === "number" && typeof obj.used === "number" && isFinite(obj.limit) && isFinite(obj.used)) {
      return Math.max(0, Math.floor(obj.limit - obj.used));
    }
    return null;
  }

  function applyServerQuota(qObj, opts) {
    var o = opts || {};
    var target = (qObj && qObj.quota && typeof qObj.quota === "object") ? qObj.quota : qObj;
    var nextRem = extractServerRemaining(target);
    if (nextRem === null && o.exhausted) nextRem = 0;
    if (nextRem === null) return false;
    state.serverQuotaRemaining = nextRem;
    state.serverQuotaLoaded = true;
    var nextLimit = (target && target.ask && typeof target.ask.limit === "number" && isFinite(target.ask.limit))
      ? Math.max(1, Math.floor(target.ask.limit))
      : (target && typeof target.limit === "number" && isFinite(target.limit) ? Math.max(1, Math.floor(target.limit)) : state.serverQuotaLimit);
    if (nextLimit) state.serverQuotaLimit = nextLimit;
    if (target && target.research && typeof target.research.remaining === "number" && isFinite(target.research.remaining)) {
      state.serverResearchRemaining = Math.max(0, Math.floor(target.research.remaining));
    }
    if (qObj && typeof qObj.resets_at === "string") state.serverQuotaResetsAt = qObj.resets_at;
    else if (target && typeof target.resets_at === "string") state.serverQuotaResetsAt = target.resets_at;
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      var impliedUsed = Math.max(0, (state.serverQuotaLimit || GUEST_LIMIT) - nextRem);
      try { localStorage.setItem(GUEST_KEY, String(impliedUsed)); } catch (_) {}
    }
    if (o.redraw !== false) draw();
    return true;
  }

  async function fetchServerQuota(force) {
    var ctx = state.ctx || {};
    if (ctx.signedIn) {
      state.serverQuotaAuthKey = "in";
      return null;
    }
    if (!force && state.serverQuotaLoading) return null;
    if (!force && state.serverQuotaLoaded && state.serverQuotaAuthKey === "out") return null;
    state.serverQuotaLoading = true;
    state.serverQuotaAuthKey = "out";
    try {
      var r = await apiJson("/api/search/quota");
      state.serverQuotaLoading = false;
      if (r.ok && r.data) {
        applyServerQuota(r.data, { redraw: true });
        return r.data;
      }
    } catch (_) {
      state.serverQuotaLoading = false;
    }
    return null;
  }

  function syncQuotaFromHeaders(headers, opts) {
    if (!headers || typeof headers.get !== "function") return false;
    var remRaw = headers.get("x-openaw-quota-remaining");
    if (remRaw === null || remRaw === undefined || remRaw === "") return false;
    var remNum = Number(remRaw);
    if (!isFinite(remNum)) return false;
    var limNum = Number(headers.get("x-openaw-quota-limit"));
    var usedNum = Number(headers.get("x-openaw-quota-used"));
    var qObj = { remaining: Math.max(0, Math.floor(remNum)) };
    if (isFinite(limNum) && limNum > 0) qObj.limit = Math.floor(limNum);
    if (isFinite(usedNum) && usedNum >= 0) qObj.used = Math.floor(usedNum);
    return applyServerQuota(qObj, opts || { redraw: false });
  }

  async function apiJson(path, opts) {
    var o = opts || {};
    var hdrs = Object.assign({ "Accept": "application/json", "X-OpenAW-CSRF": "1" }, o.headers || {});
    if (o.body && !hdrs["Content-Type"]) hdrs["Content-Type"] = "application/json";
    var r = await fetch(path, Object.assign({ credentials: "same-origin" }, o, { headers: hdrs }));
    if (r && r.headers) syncQuotaFromHeaders(r.headers, { redraw: false });
    var data = null;
    try { data = await r.json(); } catch (_) {}
    return { ok: r.ok, status: r.status, data: data, headers: r ? r.headers : null };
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
      fetchServerQuota();
      state.installedSlugs = {};
      state.tasks = [];
      state.docs = [];
      state.wsFiles = [];
      state.wsMembers = [];
      state.localNode = null;
      state.fleetNodes = [];
      state.wsDecisions = [];
      state.wsAnsweredDecisions = [];
      state.wsMailMessages = [];
      state.wsMailCounts = { inbox: 0, unread: 0, sent: 0, drafts: 0, archived: 0, awaiting_awdecide: 0 };
      state.decisionsLoaded = false;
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
      state.compute === "local" ? probeConnectedLocalNode() : Promise.resolve(null),
      apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/decisions"),
      apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/overview?folder=approval"),
      (state.ctx && state.ctx.signedIn)
        ? apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/files?limit=40")
        : Promise.resolve({ ok: false, data: null }),
      apiJson("/api/projects/" + encodeURIComponent(slug) + "/members")
    ];
    var res = await Promise.allSettled(reqs);
    if (res[8] && res[8].status === "fulfilled" && res[8].value.ok && res[8].value.data) {
      state.wsMembers = Array.isArray(res[8].value.data.members) ? res[8].value.data.members : [];
    } else {
      state.wsMembers = [];
    }
    if (res[7] && res[7].status === "fulfilled" && res[7].value.ok && res[7].value.data) {
      state.wsFiles = Array.isArray(res[7].value.data.files) ? res[7].value.data.files : [];
    }
    if (res[5] && res[5].status === "fulfilled" && res[5].value.ok && res[5].value.data) {
      state.wsDecisions = Array.isArray(res[5].value.data.decisions) ? res[5].value.data.decisions : [];
      state.wsAnsweredDecisions = Array.isArray(res[5].value.data.recent_answered) ? res[5].value.data.recent_answered : [];
      state.decisionCanAnswer = Boolean(res[5].value.data.can_answer);
      state.decisionCanManage = Boolean(res[5].value.data.can_manage);
      state.decisionsLoaded = true;
    }
    if (res[6] && res[6].status === "fulfilled" && res[6].value.ok && res[6].value.data) {
      state.wsMailboxInfo = res[6].value.data.mailbox || null;
      state.wsMailCounts = res[6].value.data.counts || state.wsMailCounts;
      if (state.mailboxFolder === "needs_you" || !state.wsMailLoadedFolder) {
        state.wsMailMessages = Array.isArray(res[6].value.data.messages) ? res[6].value.data.messages : [];
        state.wsMailLoadedFolder = "approval";
      }
    }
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

  var WORKSPACE_TAB_ALIASES = {
    "Docs": "ws:__docs__",
    "Tasks": "ws:__tasks__",
    "Dev": "ws:__dev__",
    "Repos": "ws:__dev__",
    "Agents": "ws:__agents__",
    "Swarms": "ws:__swarms__",
    "Gidora": "ws:__gidora__",
    "CRM": "ws:__crm__",
    "Mail": "ws:mail",
    "Decisions": "Mailbox"
  };

  var ALLOWED_OPEN_TABS = {
    "Workspace": 1, "Linux OS": 1, "Build": 1, "Files": 1, "Artifact": 1,
    "Apps": 1, "OpenAWFeed": 1, "AitherOne": 1, "Blogs": 1, "Studio": 1,
    "People": 1, "Connectors": 1, "Mailbox": 1, "Decisions": 1,
    "ws:__tasks__": 1, "ws:__docs__": 1, "ws:__dev__": 1, "ws:__room__": 1,
    "ws:__mesh__": 1, "ws:__hydra_ops__": 1, "ws:__servidora__": 1,
    "ws:__sophidora__": 1, "ws:__whisperwell__": 1, "ws:__serenehr__": 1,
    "ws:__greetwell__": 1, "ws:__datawell__": 1, "ws:__uprize_roles__": 1,
    "ws:__crm__": 1, "ws:__gidora__": 1, "ws:mail": 1, "ws:__agents__": 1,
    "ws:__swarms__": 1
  };

  function openTabById(tabId, opts) {
    var raw = String(tabId || "").trim();
    var mapped = WORKSPACE_TAB_ALIASES[raw] || raw;
    if (!ALLOWED_OPEN_TABS[mapped]) return false;
    state.userPickedTab = true;
    var o = opts && typeof opts === "object" ? opts : {};
    if (mapped === "Build") {
      state.mode = "build";
      if (o.prompt) {
        state.hasEphemeralWork = true;
      }
      openTab("Build");
      if (o.prompt) {
        setTimeout(function () {
          var qEl = document.getElementById("oaw3Q");
          if (qEl) {
            qEl.value = String(o.prompt).slice(0, 2000);
            syncComposerHeight(qEl);
            try { qEl.focus(); } catch (_) {}
          }
        }, 40);
      }
      return true;
    }
    openTab(mapped);
    return true;
  }

  function openTab(tabId) {
    if (!tabId) return;
    if (WORKSPACE_TAB_ALIASES[tabId]) tabId = WORKSPACE_TAB_ALIASES[tabId];
    if (tabId === "awcopilot") tabId = "Workspace";
    if (tabId === "Messenger") {
      if (state.activeTab !== "Messenger") state.tabHistory.push(state.activeTab);
      state.activeTab = "Messenger";
      state.rightOpen = true;
      state.menuOpen = false;
      draw();
      return;
    }
    if (tabId === "Desktop" || tabId === "AitherOS") {
      if (state.activeTab !== "Workspace") state.tabHistory.push(state.activeTab);
      if (state.tabs.indexOf("Workspace") === -1) state.tabs.unshift("Workspace");
      state.forceWsOs = true;
      state.pendingWsWindow = "aitheros";
      state.activeTab = "Workspace";
      state.rightOpen = true;
      state.menuOpen = false;
      persistTabsState();
      draw();
      return;
    }
    if (tabId === "Linux OS") {
      state.hasEphemeralWork = true;
      state.userPickedTab = true;
      if (state.activeTab !== "Linux OS") state.tabHistory.push(state.activeTab);
      if (state.tabs.indexOf("Linux OS") === -1) state.tabs.push("Linux OS");
      state.activeTab = "Linux OS";
      state.rightOpen = true;
      state.menuOpen = false;
      persistTabsState();
      draw();
      return;
    }
    if (tabId === "awnix OS" || tabId === "awnix Linux 7" || tabId === "awnix") {
      state.hasEphemeralWork = true;
      if (state.activeTab !== "Workspace") state.tabHistory.push(state.activeTab);
      if (state.tabs.indexOf("Workspace") === -1) state.tabs.unshift("Workspace");
      state.forceWsOs = true;
      state.pendingWsWindow = "awnix";
      state.activeTab = "Workspace";
      state.rightOpen = true;
      state.menuOpen = false;
      persistTabsState();
      draw();
      return;
    }
    if (state.tabs.indexOf("Workspace") === -1) state.tabs.unshift("Workspace");
    if (state.activeTab !== tabId) state.tabHistory.push(state.activeTab);
    if (state.tabs.indexOf(tabId) === -1) state.tabs.push(tabId);
    state.activeTab = tabId;
    state.rightOpen = true;
    state.menuOpen = false;
    persistTabsState();
    draw();
  }

  function extractArtifactFromText(rawText, titleHint) {
    var src = String(rawText || "");
    if (!src.trim()) return null;
    var best = null;
    var fenceRe = /```([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)```/g;
    var m;
    while ((m = fenceRe.exec(src)) !== null) {
      var lang = String(m[1] || "txt").trim().toLowerCase();
      var code = String(m[2] || "").trim();
      if (!code || code.length < 24) continue;
      var isRenderable = lang === "html" || lang === "htm" || lang === "svg" || lang === "jsx" || lang === "tsx" || lang === "react";
      var isRichCode = isRenderable || (code.split("\n").length >= 4 && code.length >= 90 && lang !== "sh" && lang !== "bash");
      if (!isRichCode) continue;
      if (!best || (isRenderable && !best.isRenderable) || (isRenderable === best.isRenderable && code.length > best.code.length)) {
        best = { lang: lang || "txt", code: code, isRenderable: isRenderable };
      }
    }
    if (!best) {
      var rawSvg = src.match(/<svg[\s>][\s\S]*?<\/svg>/i);
      if (rawSvg && rawSvg[0] && rawSvg[0].length >= 40) {
        best = { lang: "svg", code: rawSvg[0].trim(), isRenderable: true };
      } else if (/<!doctype html|<html[\s>]/i.test(src)) {
        var htmlMatch = src.match(/(?:<!doctype html[\s\S]*?<\/html>|<html[\s\S]*?<\/html>)/i);
        if (htmlMatch && htmlMatch[0]) best = { lang: "html", code: htmlMatch[0].trim(), isRenderable: true };
      }
    }
    if (!best) return null;
    var kind = (best.lang === "svg") ? "svg" : (best.lang === "html" || best.lang === "htm") ? "html" : (best.lang === "jsx" || best.lang === "tsx" || best.lang === "react") ? "react" : (best.lang === "md" || best.lang === "markdown") ? "markdown" : "code";
    return {
      id: "art_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      title: String(titleHint || (kind === "svg" ? "Vector Graphic" : kind === "html" ? "Interactive HTML Artifact" : ("Generated " + (best.lang || "Code")))).slice(0, 80),
      kind: kind,
      lang: best.lang,
      code: best.code,
      createdAt: Date.now()
    };
  }

  function wrapArtifactPreviewHtml(art) {
    if (!art) return "";
    if (art.kind === "svg") {
      return '<!doctype html><html lang="en"><head><meta charset="utf-8"><style>html,body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080B;color:#E4E8F0;padding:16px;box-sizing:border-box}svg{max-width:100%;max-height:92vh;height:auto}</style></head><body>' + art.code + "</body></html>";
    }
    if (art.kind === "html") {
      if (/<html[\s>]/i.test(art.code)) return art.code;
      return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:18px;background:#07080B;color:#E4E8F0;font-family:Inter,system-ui,sans-serif;line-height:1.5}a{color:#38BDF8}</style></head><body>' + art.code + "</body></html>";
    }
    if (art.kind === "react") {
      var escCode = String(art.code || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return '<!doctype html><html lang="en"><head><meta charset="utf-8"><style>body{margin:0;padding:18px;background:#07080B;color:#E4E8F0;font-family:Inter,system-ui,sans-serif}pre{background:#0C0E14;border:1px solid rgba(255,255,255,.12);padding:14px;border-radius:10px;overflow:auto;font:12.5px/1.5 ui-monospace,monospace;color:#E4E8F0}</style></head><body><div style="font-size:12px;color:#38BDF8;margin-bottom:8px;font-weight:700">JSX / React Artifact · Click Deploy to OS to compile via WFP</div><pre><code>' + escCode + "</code></pre></body></html>";
    }
    return "";
  }

  function syncArtifactSandboxFrame() {
    var art = state.activeArtifact;
    var fr = document.getElementById("oaw3ArtSandbox");
    if (!art || !fr || !fr.contentWindow || art.kind === "wfp") return;
    var htmlDoc = wrapArtifactPreviewHtml(art);
    if (!htmlDoc) return;
    try {
      fr.contentWindow.postMessage({ __openaw_render: 1, html: htmlDoc, slug: art.id || "artifact", storage: {} }, "*");
    } catch (_) {}
  }

  function registerAndRevealArtifact(art, openNow) {
    if (!art) return null;
    state.artifacts = (state.artifacts || []).filter(function (a) { return a.id !== art.id; });
    state.artifacts.unshift(art);
    if (state.artifacts.length > 20) state.artifacts.length = 20;
    state.activeArtifact = art;
    state.hasEphemeralWork = true;
    state.artifactMode = "preview";
    if (openNow !== false) {
      state.userPickedTab = true;
      if (state.tabs.indexOf("Artifact") === -1) state.tabs.push("Artifact");
      state.activeTab = "Artifact";
      state.rightOpen = true;
      state.menuOpen = false;
      persistTabsState();
    }
    return art;
  }

  function maybeAutoRevealArtifactFromMsg(msg, promptHint) {
    if (!msg) return;
    var art = msg.artifact || null;
    if (!art && msg.text) {
      art = extractArtifactFromText(msg.text, promptHint);
    }
    if (art) {
      msg.artifact = art;
      registerAndRevealArtifact(art, true);
    }
  }

  function closeTab(tabId) {
    if (!tabId || tabId === "Workspace") return;
    var prevIdx = state.tabs.indexOf(tabId);
    state.tabs = state.tabs.filter(function (t) { return t !== tabId; });
    state.tabHistory = (state.tabHistory || []).filter(function (t) { return t !== tabId && state.tabs.indexOf(t) !== -1; });
    if (state.mountedPanelKey && state.mountedPanelKey.indexOf(":" + tabId) !== -1) {
      state.mountedPanelKey = "";
    }
    if (state.activeTab === tabId) {
      var prevTab = state.tabHistory.length ? state.tabHistory.pop() : "";
      state.activeTab = (prevTab && state.tabs.indexOf(prevTab) !== -1)
        ? prevTab
        : (state.tabs[Math.max(0, prevIdx - 1)] || state.tabs[state.tabs.length - 1] || "Workspace");
    }
    persistTabsState();
    draw();
  }

  function getDesiredLinuxSrc() {
    return "/linux?workspace=" + encodeURIComponent(state.slug || "openaw");
  }

  function formatAwnixDistroLabel(meta) {
    var raw = String((meta && (meta.distro || meta.rootfs)) || "").trim();
    if (raw) {
      if (/fallback|busybox/i.test(raw)) return "BusyBox fallback";
      if (/awnix|kwroot|erofs/i.test(raw)) return "awnix-browser kwroot";
      return raw;
    }
    return state.linuxStatus === "ready" ? "awnix-browser kwroot" : "awnix-browser (booting)";
  }

  function formatAwzealEngineInfo(azMeta, lxMeta) {
    var az = azMeta || {};
    var lx = lxMeta || {};
    var rawBackend = String(az.backend || lx.awzealBackend || "").trim();
    var backendLabel = "";
    if (/webgpu/i.test(rawBackend)) {
      backendLabel = "WebGPU";
    } else if (/mt|simd|wasm/i.test(rawBackend)) {
      backendLabel = "awzeal-mt.wasm";
    } else if (rawBackend) {
      backendLabel = rawBackend;
    } else if (az.webgpu === true) {
      backendLabel = "WebGPU";
    } else if (az.wasm === true || lx.crossOriginIsolated) {
      backendLabel = "awzeal-mt.wasm";
    } else if (typeof navigator !== "undefined" && navigator.gpu) {
      backendLabel = "WebGPU";
    } else {
      backendLabel = "awzeal-mt.wasm";
    }
    var stLower = String(az.status || "").toLowerCase();
    var loaded = Boolean(az.loaded || lx.awzealLoaded || stLower === "live" || stLower === "loaded");
    var model = String(az.model || lx.awzealModel || "").trim();
    var tps = typeof az.tokPerSec === "number" && isFinite(az.tokPerSec) && az.tokPerSec > 0 ? az.tokPerSec.toFixed(1) : "";
    var progress = typeof az.progress === "number" && isFinite(az.progress) ? Math.max(0, Math.min(100, Math.round(az.progress))) : null;
    var laneStatus = "done";
    var summary = "";
    if (loaded) {
      laneStatus = "done";
      summary = backendLabel + " live" + (model ? (" · " + model) : "") + (tps ? (" · " + tps + " tok/s") : "");
    } else if (stLower === "loading" || (progress !== null && progress > 0 && progress < 100)) {
      laneStatus = "running";
      summary = backendLabel + " · loading weights" + (progress !== null ? (" " + progress + "%") : "...");
    } else if (stLower === "error") {
      laneStatus = "error";
      summary = backendLabel + " · " + (az.error || "unavailable");
    } else if (rawBackend || az.status || state.linuxStatus === "ready") {
      laneStatus = "done";
      summary = backendLabel + " ready" + (model ? (" · " + model + " (on-demand)") : " · weights on-demand");
    } else {
      laneStatus = "running";
      summary = backendLabel + " · probing capability...";
    }
    return {
      backend: backendLabel,
      label: "awzeal · " + backendLabel,
      loaded: loaded,
      model: model,
      status: laneStatus,
      summary: summary
    };
  }

  function getActiveLinuxFrame() {
    var osFr = document.querySelector("#oaw3WsHost iframe.oaw-awnix-frame");
    if (osFr && osFr.contentWindow) return osFr;
    var mainFr = document.querySelector("#main iframe.oaw-awnix-frame");
    if (mainFr && mainFr.contentWindow) return mainFr;
    return document.getElementById("oaw3LinuxFrame");
  }

  function syncWorkspaceToLinuxFrame() {
    var fr = getActiveLinuxFrame();
    if (!fr || !fr.contentWindow || state.linuxStatus !== "ready") return;
    var slug = state.slug || "openaw";
    if (state.linuxWorkspaceSynced === slug) return;
    try {
      fr.contentWindow.postMessage({ type: "openaw:linux-sync", workspace: slug }, window.location.origin);
      state.linuxWorkspaceSynced = slug;
    } catch (_) {}
  }

  function ensureLinuxKernelBooted(openTabNow) {
    var desiredCopilotSrc = "https://studio.aitherium.com/copilot/sidepanel.html?host=openaw&space=" + encodeURIComponent(state.slug || "openaw");
    ensureGlobalDock(desiredCopilotSrc);
    if (openTabNow) {
      state.userPickedTab = true;
      state.forceWsOs = true;
      state.pendingWsWindow = "awnix";
      state.activeTab = "Workspace";
      state.rightOpen = true;
      drawDock();
    }
    var activeFr = getActiveLinuxFrame();
    if (activeFr && activeFr.id !== "oaw3LinuxFrame") {
      if (state.linuxStatus === "idle") state.linuxStatus = "booting";
      return activeFr;
    }
    var fr = document.getElementById("oaw3LinuxFrame");
    if (fr && !state.linuxSrc) {
      var targetUrl = getDesiredLinuxSrc();
      state.linuxStatus = "booting";
      state.linuxSrc = targetUrl;
      state.linuxWorkspaceSynced = state.slug || "openaw";
      fr.src = targetUrl;
    }
    return fr;
  }

  function waitForLinuxReady(timeoutMs) {
    if (state.linuxStatus === "ready") {
      return Promise.resolve(state.linuxMeta || { status: "ready", uname: "Linux 7.3.4+ aarch64" });
    }
    return new Promise(function (resolve, reject) {
      var ms = timeoutMs || 45000;
      var entry = { resolve: resolve, reject: reject, timer: null };
      entry.timer = setTimeout(function () {
        state.linuxReadyWaiters = state.linuxReadyWaiters.filter(function (w) { return w !== entry; });
        reject(new Error("awnix Linux 7 kernel boot timed out after " + Math.round(ms / 1000) + "s. Open awnix Linux 7 in Workspace to inspect boot telemetry."));
      }, ms);
      state.linuxReadyWaiters.push(entry);
    });
  }

  function execInBrowserLinux(command, timeoutMs) {
    var wasWarm = state.linuxStatus === "ready";
    var fr = ensureLinuxKernelBooted(!wasWarm);
    if (!fr) return Promise.reject(new Error("awnix Linux 7 frame unavailable."));
    return waitForLinuxReady(45000).then(function (meta) {
      return new Promise(function (resolve, reject) {
        var liveFr = getActiveLinuxFrame();
        if (!liveFr || !liveFr.contentWindow) {
          reject(new Error("awnix Linux 7 iframe is not mounted."));
          return;
        }
        state.linuxExecSeq = (state.linuxExecSeq || 0) + 1;
        var execId = "oaw_lx_" + Date.now().toString(36) + "_" + state.linuxExecSeq;
        var execTimeout = timeoutMs || 25000;
        var timer = setTimeout(function () {
          delete state.linuxPendingExecs[execId];
          reject(new Error("awnix Linux 7 command timed out after " + Math.round(execTimeout / 1000) + "s."));
        }, execTimeout + 2000);
        state.linuxPendingExecs[execId] = { resolve: resolve, reject: reject, timer: timer, meta: meta };
        try {
          liveFr.contentWindow.postMessage(
            { type: "openaw:linux-exec", id: execId, command: String(command || ""), timeoutMs: execTimeout },
            window.location.origin
          );
        } catch (err) {
          clearTimeout(timer);
          delete state.linuxPendingExecs[execId];
          reject(err);
        }
      });
    });
  }

  function wrapCodeBlockForLinux(code, lang) {
    var cleanCode = String(code || "").replace(/\r\n/g, "\n").trim();
    var l = String(lang || "").toLowerCase();
    if (l === "python" || l === "python3" || l === "py") {
      return "cat <<'__OAW_PY_EOF__' > /tmp/oaw_run.py\n" + cleanCode + "\n__OAW_PY_EOF__\n" +
        "if command -v python3 >/dev/null 2>&1; then python3 /tmp/oaw_run.py; " +
        "elif command -v python >/dev/null 2>&1; then python /tmp/oaw_run.py; " +
        "else echo 'python3 is not installed in fallback BusyBox rootfs; script saved to /tmp/oaw_run.py'; ls -la /tmp/oaw_run.py; fi";
    }
    if (l === "console" || l === "terminal") {
      var lines = cleanCode.split("\n");
      var nonEmpty = lines.filter(function (ln) { return ln.trim().length > 0; });
      if (nonEmpty.length && nonEmpty.every(function (ln) { return /^\s*\$\s+/.test(ln); })) {
        return lines.map(function (ln) { return ln.replace(/^\s*\$\s+/, ""); }).join("\n");
      }
    }
    return cleanCode;
  }

  async function runBrowserLinuxCommand(command, opts) {
    var cmd = String(command || "").trim();
    if (!cmd) return;
    var o = opts || {};
    state.hasEphemeralWork = true;
    state.userPickedTab = true;
    if (state.tabs.indexOf("Linux OS") === -1) state.tabs.push("Linux OS");
    state.activeTab = "Linux OS";
    state.rightOpen = true;
    drawDock();
    var wasWarm = state.linuxStatus === "ready";
    var startedAt = Date.now();
    var initDistro = formatAwnixDistroLabel(state.linuxMeta);
    var initAwzeal = formatAwzealEngineInfo(state.awzealMeta, state.linuxMeta);
    var hoodReason = "awnix Linux 7 (" + initDistro + ") -> 7.3.4+ aarch64 + " + initAwzeal.label + " -> 0 bytes sent to server";
    if (o.pushUserMsg) {
      state.chat.push({ me: o.userLabel || ("awnix: " + cmd) });
    }
    var liveMsg = {
      text: "",
      streaming: true,
      linuxRun: {
        command: cmd,
        stdout: "",
        exitCode: null,
        elapsedMs: null,
        ok: null,
        running: true,
        uname: (state.linuxMeta && state.linuxMeta.uname) || "Linux 7.3.4+ aarch64",
        distro: initDistro,
        awzealBackend: initAwzeal.backend
      },
      hood: {
        live: true,
        defaultOpen: true,
        startedAt: startedAt,
        headline: hoodReason,
        reasons: [
          "Distro: " + initDistro + " (in-browser Linux 7 unkernel)",
          "Engine: " + initAwzeal.label + " — " + initAwzeal.summary,
          "Isolation: 0 bytes sent to server"
        ],
        lanes: [
          { lane: "kernel", label: "awnix Linux 7", status: wasWarm ? "done" : "running", summary: wasWarm ? ((state.linuxMeta && state.linuxMeta.uname) || "Warm aarch64 kernel ready") : "Booting awnix Linux 7 (7.3.4+ aarch64) in browser..." },
          { lane: "rootfs", label: "Distro", status: "running", summary: initDistro + " · executing command..." },
          { lane: "awzeal", label: initAwzeal.label, status: initAwzeal.status, summary: initAwzeal.summary },
          { lane: "privacy", label: "Zero-Server Isolation", status: "done", elapsed_ms: 0, summary: "0 bytes sent to server" }
        ]
      },
      meta: "awnix Linux 7 (" + initDistro + " · " + initAwzeal.backend + ") · running..."
    };
    state.chat.push(liveMsg);
    state.loading = false;
    draw();
    var lxTick = setInterval(function () {
      var el = document.querySelector("[data-3livems='1']");
      if (el && liveMsg.hood && liveMsg.hood.live) {
        el.textContent = ((Date.now() - startedAt) / 1000).toFixed(1) + "s";
      }
    }, 150);
    try {
      var res = await execInBrowserLinux(cmd, o.timeoutMs || 25000);
      clearInterval(lxTick);
      var totalMs = Date.now() - startedAt;
      var execMs = typeof res.elapsedMs === "number" ? res.elapsedMs : totalMs;
      var exitCode = typeof res.exitCode === "number" ? res.exitCode : (res.ok ? 0 : 1);
      var outStr = String(res.stdout == null ? "" : res.stdout).replace(/\r\n/g, "\n");
      if (!outStr && res.error) outStr = String(res.error);
      if (res.distro && state.linuxMeta) state.linuxMeta.distro = String(res.distro);
      if (res.awzealBackend && state.linuxMeta) state.linuxMeta.awzealBackend = String(res.awzealBackend);
      var unameStr = (state.linuxMeta && state.linuxMeta.uname) || "Linux 7.3.4+ aarch64";
      var doneDistro = formatAwnixDistroLabel(state.linuxMeta);
      var doneAwzeal = formatAwzealEngineInfo(state.awzealMeta, state.linuxMeta);
      liveMsg.streaming = false;
      liveMsg.linuxRun = {
        command: cmd,
        stdout: outStr,
        exitCode: exitCode,
        elapsedMs: execMs,
        ok: exitCode === 0,
        running: false,
        uname: unameStr,
        distro: doneDistro,
        awzealBackend: doneAwzeal.backend
      };
      liveMsg.text = "```sh\n$ " + cmd + "\n" + (outStr || "(no output)") + "\n```\nExit code: " + exitCode + " (" + execMs + " ms · " + doneDistro + " · " + doneAwzeal.backend + " · 0 bytes sent to server)";
      liveMsg.hood = {
        live: false,
        defaultOpen: false,
        elapsedMs: totalMs,
        error: exitCode !== 0,
        headline: "awnix Linux 7 (" + doneDistro + ") · " + doneAwzeal.backend + " · exit " + exitCode + " · " + execMs + " ms · 0 bytes sent to server",
        reasons: [
          "Distro: " + doneDistro + " (" + unameStr + ")",
          "Engine: " + doneAwzeal.label + " — " + doneAwzeal.summary,
          "Isolation: 0 bytes sent to server"
        ],
        lanes: [
          { lane: "kernel", label: "awnix Linux 7", status: "done", elapsed_ms: (state.linuxMeta && state.linuxMeta.bootMs) || 0, summary: unameStr },
          { lane: "rootfs", label: "Distro", status: exitCode === 0 ? "done" : "error", elapsed_ms: execMs, summary: doneDistro + " · exit " + exitCode },
          { lane: "awzeal", label: doneAwzeal.label, status: doneAwzeal.status, summary: doneAwzeal.summary },
          { lane: "privacy", label: "Zero-Server Isolation", status: "done", elapsed_ms: 0, summary: "0 bytes sent to server" }
        ]
      };
      liveMsg.meta = "awnix Linux 7 (" + doneDistro + " · " + doneAwzeal.backend + ") · exit " + exitCode + " · " + execMs + " ms · 0 bytes sent to server";
      persistTurnToThread(o.userLabel || cmd, liveMsg);
      draw();
    } catch (err) {
      clearInterval(lxTick);
      var errMs = Date.now() - startedAt;
      var errMsg = (err && err.message) ? err.message : "Failed to execute in awnix Linux 7 browser kernel.";
      var errDistro = formatAwnixDistroLabel(state.linuxMeta);
      var errAwzeal = formatAwzealEngineInfo(state.awzealMeta, state.linuxMeta);
      liveMsg.streaming = false;
      liveMsg.linuxRun = {
        command: cmd,
        stdout: errMsg,
        exitCode: 1,
        elapsedMs: errMs,
        ok: false,
        running: false,
        uname: (state.linuxMeta && state.linuxMeta.uname) || "Linux 7.3.4+ aarch64",
        distro: errDistro,
        awzealBackend: errAwzeal.backend
      };
      liveMsg.text = "awnix Linux 7 in-browser execution error: " + errMsg;
      liveMsg.hood = {
        live: false,
        defaultOpen: true,
        elapsedMs: errMs,
        error: true,
        headline: "awnix Linux 7 (" + errDistro + ") · error (" + errMs + " ms)",
        reasons: [
          "Distro: " + errDistro,
          "Engine: " + errAwzeal.label + " — " + errAwzeal.summary,
          "Isolation: 0 bytes sent to server"
        ],
        lanes: [
          { lane: "kernel", label: "awnix Linux 7", status: state.linuxStatus === "ready" ? "done" : "error", summary: errMsg },
          { lane: "awzeal", label: errAwzeal.label, status: errAwzeal.status, summary: errAwzeal.summary },
          { lane: "privacy", label: "Zero-Server Isolation", status: "done", elapsed_ms: 0, summary: "0 bytes sent to server" }
        ]
      };
      liveMsg.meta = "awnix Linux 7 (" + errDistro + " · " + errAwzeal.backend + ") · error · 0 bytes sent to server";
      draw();
    }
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

  // ── Interactive In-Chat Agent Creator (replaces standalone form page; /docs/agents holds docs) ──
  var AGENT_DRAFT_KEY = "openaw.agent_portal.draft.v1";
  var pendingCreateAgentOpts = null;

  var AGENT_FALLBACK_CATALOG = {
    autonomy_tiers: [
      { id: "t2_ask_first", code: "T2", label: "Ask First", badge: "Full Control", summary: "Prepares every draft or action and waits for your tap before anything happens." },
      { id: "t1_morning_brief", code: "T1", label: "60-Second Morning Brief", badge: "Recommended", recommended: true, summary: "Organizes updates overnight into one calm daily brief you approve in 1 click." },
      { id: "t0_quiet_autopilot", code: "T0", label: "Quiet Autopilot", badge: "Hands-Free", summary: "Runs routine safe tasks quietly with timestamped, undoable receipts." }
    ],
    superpowers: [
      { id: "morning_brief", label: "Morning Brief", icon: "⚡", module: "hydra-ops" },
      { id: "whisperwell_chat", label: "Whisperwell Chat", icon: "💬", module: "whisperwell" },
      { id: "servidora_helpdesk", label: "Servidora Help Desk", icon: "⛨", module: "servidora" },
      { id: "sophidora_wiki", label: "Sophidora Wiki", icon: "❖", module: "sophidora" },
      { id: "serenehr_people", label: "SereneHR People", icon: "👥", module: "serenehr" },
      { id: "web_research", label: "Web Research", icon: "⌕", module: "aither-search" },
      { id: "daily_reminders", label: "Daily Reminders (Coming soon)", icon: "⏰", module: "workloads" }
    ],
    templates: [
      {
        id: "morning-ops", icon: "⚡", name: "Morning Ops Assistant",
        tagline: "Turn overnight chaos into a 60-second plan.",
        default_agent_name: "Sunny Ops",
        default_goal: "Summarize my overnight updates, flag anything urgent, and draft quick replies for my 60-second morning review.",
        default_tier: "t1_morning_brief",
        default_superpowers: ["morning_brief", "servidora_helpdesk", "whisperwell_chat"]
      },
      {
        id: "personal-research", icon: "⌕", name: "Personal Research & Writer",
        tagline: "Verify sources, cite cleanly, and draft briefs.",
        default_agent_name: "Lyra Briefs",
        default_goal: "Research topics I care about with real sources, organize key notes in my wiki, and prepare crisp 1-page summaries.",
        default_tier: "t1_morning_brief",
        default_superpowers: ["web_research", "sophidora_wiki", "morning_brief"]
      },
      {
        id: "small-business", icon: "🏪", name: "Small Business Helper",
        tagline: "Customer care, onboarding & zero dropped balls.",
        default_agent_name: "Shopkeeper AI",
        default_goal: "Keep customer requests moving, organize team time-off and onboarding steps, and turn common questions into reusable guides.",
        default_tier: "t1_morning_brief",
        default_superpowers: ["morning_brief", "servidora_helpdesk", "sophidora_wiki", "serenehr_people"]
      },
      {
        id: "life-schedule", icon: "🌿", name: "Life & Schedule Companion (Reminders coming soon)",
        tagline: "Organize household tasks, notes & family planning (automated reminders coming soon).",
        default_agent_name: "Clover Guide",
        default_goal: "Help organize household tasks, travel notes, and research in one calm workspace.",
        default_tier: "t2_ask_first",
        default_superpowers: ["web_research"]
      },
      {
        id: "community-space", icon: "✦", name: "Community & Space Helper",
        tagline: "Welcome newcomers, answer FAQs & track decisions.",
        default_agent_name: "Beacon Host",
        default_goal: "Welcome new members, keep FAQs current in our wiki, and gather open community questions for my daily review.",
        default_tier: "t1_morning_brief",
        default_superpowers: ["whisperwell_chat", "sophidora_wiki", "morning_brief"]
      },
      {
        id: "side-project", icon: "🚀", name: "Side Project Builder",
        tagline: "Track ideas, specs, feedback & next steps.",
        default_agent_name: "Forge Buddy",
        default_goal: "Capture product ideas, organize launch checklists, research competitors, and keep weekly milestones moving.",
        default_tier: "t1_morning_brief",
        default_superpowers: ["web_research", "sophidora_wiki", "morning_brief"]
      }
    ]
  };

  function agentCatalog() {
    return state.agentCreator.catalog || AGENT_FALLBACK_CATALOG;
  }

  function sanitizeAgentSlugLocal(raw) {
    var s = String(raw || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
    return s || "my-agent";
  }

  function sanitizeAgentSpaceLocal(raw) {
    var s = String(raw || "").trim().toLowerCase().replace(/^[sw]\//, "");
    return /^[a-z0-9][a-z0-9-]{0,48}$/.test(s) ? s : "";
  }

  function activeAgentTemplate() {
    var list = agentCatalog().templates || AGENT_FALLBACK_CATALOG.templates;
    return list.find(function (t) { return t.id === state.agentCreator.draft.role_template; }) || list[0];
  }

  function activeAgentTier() {
    var list = agentCatalog().autonomy_tiers || AGENT_FALLBACK_CATALOG.autonomy_tiers;
    return list.find(function (t) { return t.id === state.agentCreator.draft.autonomy_tier; }) || list[1] || list[0];
  }

  function persistAgentCreatorDraft() {
    try { localStorage.setItem(AGENT_DRAFT_KEY, JSON.stringify(state.agentCreator.draft)); } catch (_) {}
  }

  function loadAgentCreatorDraft() {
    try {
      var raw = localStorage.getItem(AGENT_DRAFT_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state.agentCreator.draft = Object.assign({}, state.agentCreator.draft, parsed);
          if (!Array.isArray(state.agentCreator.draft.superpowers) || !state.agentCreator.draft.superpowers.length) {
            state.agentCreator.draft.superpowers = ["morning_brief"];
          }
        }
      }
    } catch (_) {}
  }

  function buildPortableAgentManifest(draft) {
    var d = draft || state.agentCreator.draft;
    var slug = sanitizeAgentSlugLocal(d.name);
    var tiers = agentCatalog().autonomy_tiers || AGENT_FALLBACK_CATALOG.autonomy_tiers;
    var tier = tiers.find(function (t) { return t.id === d.autonomy_tier; }) || tiers[1] || tiers[0];
    var allPowers = agentCatalog().superpowers || AGENT_FALLBACK_CATALOG.superpowers;
    var powers = Array.isArray(d.superpowers) && d.superpowers.length ? d.superpowers.slice() : ["morning_brief"];
    var modules = [];
    powers.forEach(function (pid) {
      var found = allPowers.find(function (p) { return p.id === pid; });
      if (found && found.module && modules.indexOf(found.module) === -1) modules.push(found.module);
    });
    return {
      schema: "aither.agent.portable/v1",
      format: "openaw-agent-blueprint",
      exported_at: new Date().toISOString(),
      agent: {
        slug: slug,
        name: String(d.name || "My Agent").trim() || "My Agent",
        role_template: d.role_template || "morning-ops",
        goal: String(d.goal || "").trim(),
        space_slug: sanitizeAgentSpaceLocal(d.space_slug) || null,
        autonomy: {
          tier_id: tier.id,
          trust_level: tier.code,
          label: tier.label,
          hard_t2_floor: ["external_send", "delete_data", "security_patch", "billing_write"],
          receipts_required: true,
          rollback_enabled: true
        },
        superpowers: powers,
        awpack_modules: modules,
        openaw_origin: window.location.origin,
        import_commands: {
          awdk_cli: "pip install awdk && adk agent import " + slug + ".aither-agent.json",
          android_release: "https://github.com/Aitherium/awdk/releases/tag/aither-android-v1.9.50",
          desktop_release: "https://github.com/Aitherium/awdesk/releases"
        }
      }
    };
  }

  function triggerAgentJsonDownload(draft) {
    var d = draft || state.agentCreator.draft;
    var manifest = buildPortableAgentManifest(d);
    var fname = sanitizeAgentSlugLocal(d.name) + ".aither-agent.json";
    var blob = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return fname;
  }

  function ensureAgentCreatorCatalog() {
    if (state.agentCreator.catalogLoaded) return Promise.resolve(agentCatalog());
    state.agentCreator.catalogLoaded = true;
    return apiJson("/api/agent-portal/templates").then(function (r) {
      if (r.ok && r.data && Array.isArray(r.data.templates)) {
        state.agentCreator.catalog = r.data;
        draw();
      }
      return agentCatalog();
    }).catch(function () { return agentCatalog(); });
  }

  function loadSavedPortalAgents() {
    var ctx = state.ctx || {};
    if (!ctx.signedIn) return Promise.resolve([]);
    return apiJson("/api/agent-portal/mine").then(function (r) {
      if (r.ok && r.data && Array.isArray(r.data.agents)) {
        state.agentCreator.savedAgents = r.data.agents;
        draw();
      }
      return state.agentCreator.savedAgents;
    }).catch(function () { return []; });
  }

  function inferPowersFromText(text) {
    var low = String(text || "").toLowerCase();
    var picked = [];
    function add(id) { if (picked.indexOf(id) === -1) picked.push(id); }
    if (/\b(morning|brief|digest|overnight|summary|summarize|triage|daily)\b/.test(low)) add("morning_brief");
    if (/\b(research|web|search|news|cite|citation|sources?|competitor|monitor|scrape)\b/.test(low)) add("web_research");
    if (/\b(support|ticket|help\s*desk|customer|incident|servidora|issue)\b/.test(low)) add("servidora_helpdesk");
    if (/\b(wiki|docs?|handbook|knowledge|kb|notes?|sophidora|faq|guide)\b/.test(low)) add("sophidora_wiki");
    if (/\b(chat|team|channel|discord|slack|whisperwell|community|messages?|replies?)\b/.test(low)) add("whisperwell_chat");
    if (/\b(hr|hire|hiring|onboard|pto|people|employee|serenehr|team\s+directory)\b/.test(low)) add("serenehr_people");
    if (/\b(remind|reminder|schedule|calendar|deadline|follow[\s-]?up|todo|to-do|routine)\b/.test(low)) add("daily_reminders");
    if (!picked.length) picked = ["morning_brief", "web_research"];
    return picked;
  }

  function inferNameFromGoal(text) {
    var mNamed = /(?:named|called|name\s*(?:it|him|her|:)?)\s+["']?([A-Za-z0-9][A-Za-z0-9 _-]{1,36})["']?/i.exec(text);
    if (mNamed) {
      var cand = mNamed[1].replace(/\b(that|who|which|to|for|and|with)\b.*$/i, "").trim();
      if (cand.length >= 2) return cand.slice(0, 40);
    }
    var low = String(text || "").toLowerCase();
    if (/\b(research|news|paper|citation|report)\b/.test(low)) return "Research Briefs";
    if (/\b(support|ticket|customer|help\s*desk)\b/.test(low)) return "Support Desk AI";
    if (/\b(sales|crm|deal|lead|outreach)\b/.test(low)) return "Pipeline Partner";
    if (/\b(schedule|calendar|life|family|household|remind)\b/.test(low)) return "Clover Guide";
    if (/\b(code|pr|github|repo|bug|deploy|dev)\b/.test(low)) return "Forge Engineer";
    if (/\b(community|space|welcome|mod|faq)\b/.test(low)) return "Beacon Host";
    if (/\b(business|shop|invoice|hr|onboard)\b/.test(low)) return "Shopkeeper AI";
    return "My Personal Agent";
  }

  function applyAgentCreatorEditsFromText(text, isFirstGoal) {
    var ac = state.agentCreator;
    var d = ac.draft;
    var low = String(text || "").trim().toLowerCase();
    var changes = [];

    var mRename = /(?:rename(?:\s+(?:it|the\s+agent|my\s+agent))?(?:\s+to)?|call\s+it|named|name\s*(?:it\s+|is\s*|:\s*))\s*["']?([A-Za-z0-9][A-Za-z0-9 _-]{1,40})["']?/i.exec(text);
    if (mRename) {
      var nextName = mRename[1].replace(/\b(that|who|which|and\s+(?:add|set|switch|use|make|change|link|connect|remove|disable|turn|enable|save|download|test)|with\s+t[012]|in\s+s\/)\b.*$/i, "").trim();
      if (nextName.length >= 2) {
        d.name = nextName.slice(0, 80);
        changes.push("named it **" + d.name + "**");
      }
    }

    if (/\b(t2|ask[\s-]?first|always\s+ask|manual\s+approval|full\s+control)\b/.test(low)) {
      d.autonomy_tier = "t2_ask_first";
      changes.push("set autonomy to **T2 · Ask First**");
    } else if (/\b(t0|quiet\s+autopilot|hands[\s-]?free|autopilot)\b/.test(low)) {
      d.autonomy_tier = "t0_quiet_autopilot";
      changes.push("set autonomy to **T0 · Quiet Autopilot**");
    } else if (/\b(t1|morning\s+brief|daily\s+brief)\b/.test(low) && (!isFirstGoal || /\b(set|switch|use|tier|mode|autonomy)\b/.test(low))) {
      d.autonomy_tier = "t1_morning_brief";
      changes.push("set autonomy to **T1 · 60-Second Morning Brief**");
    }

    var mSpace = /\b(?:link|connect|attach|in|for|space)\s+(?:to\s+)?(?:s|w)\/([a-z0-9][a-z0-9-]{0,48})\b/i.exec(text) || /\bs\/([a-z0-9][a-z0-9-]{1,48})\b/i.exec(text);
    if (mSpace) {
      d.space_slug = sanitizeAgentSpaceLocal(mSpace[1]);
      changes.push("linked to **s/" + d.space_slug + "**");
    } else if (/\b(personal\s+only|unlink\s+space|remove\s+space|no\s+space|make\s+it\s+personal)\b/.test(low)) {
      d.space_slug = "";
      changes.push("set as a **Personal Agent**");
    }

    var powerPatterns = [
      { id: "morning_brief", label: "Morning Brief", re: /\b(morning\s+brief|daily\s+brief|digest)\b/i },
      { id: "web_research", label: "Web Research", re: /\b(web\s+research|research|search)\b/i },
      { id: "whisperwell_chat", label: "Whisperwell Chat", re: /\b(whisperwell|team\s+chat|chat)\b/i },
      { id: "servidora_helpdesk", label: "Servidora Help Desk", re: /\b(servidora|help\s*desk|support|tickets?)\b/i },
      { id: "sophidora_wiki", label: "Sophidora Wiki", re: /\b(sophidora|wiki|handbook|knowledge\s*base|\bkb\b)\b/i },
      { id: "serenehr_people", label: "SereneHR People", re: /\b(serenehr|\bhr\b|people|onboard)\b/i },
      { id: "daily_reminders", label: "Daily Reminders (Coming soon)", re: /\b(reminders?|schedule|nudges?)\b/i }
    ];
    if (!isFirstGoal && /\b(remove|disable|turn\s+off|drop|without)\b/i.test(low)) {
      powerPatterns.forEach(function (pp) {
        if (pp.re.test(text)) {
          var ix = d.superpowers.indexOf(pp.id);
          if (ix >= 0 && d.superpowers.length > 1) {
            d.superpowers.splice(ix, 1);
            changes.push("removed **" + pp.label + "**");
          }
        }
      });
    } else if (!isFirstGoal && /\b(add|enable|turn\s+on|include|give\s+it|with)\b/i.test(low)) {
      powerPatterns.forEach(function (pp) {
        if (pp.re.test(text) && d.superpowers.indexOf(pp.id) === -1) {
          d.superpowers.push(pp.id);
          changes.push("added **" + pp.label + "**");
        }
      });
    }

    var mGoal = /^(?:goal\s*:|change\s+goal\s+to|update\s+goal\s+to|make\s+it\s+focus\s+on|instead\s*,?)\s*(.+)$/i.exec(text);
    if (isFirstGoal) {
      var cleanGoal = String(text || "").replace(/^(?:please\s+)?(?:create|build|make|design|set\s*up|new)\s+(?:me\s+)?(?:a|an|my|new)?\s*(?:personal\s+|custom\s+|ai\s+)?agent\s*(?:that\s+|to\s+|for\s+|:|-)?\s*/i, "").trim();
      if (cleanGoal.length >= 6) {
        d.goal = cleanGoal.slice(0, 600);
        if (!mRename) d.name = inferNameFromGoal(text);
        d.superpowers = inferPowersFromText(text);
        changes.push("configured your agent from your description");
      }
    } else if (mGoal && mGoal[1].trim().length >= 6) {
      d.goal = mGoal[1].trim().slice(0, 600);
      changes.push("updated the goal");
    }

    if (changes.length) persistAgentCreatorDraft();
    return changes;
  }

  function pushOrRefreshAgentBuilderCard(headline, forceNewCard) {
    var ac = state.agentCreator;
    var existing = null;
    if (!forceNewCard) {
      for (var i = state.chat.length - 1; i >= 0; i--) {
        if (state.chat[i] && state.chat[i].agentBuilder) {
          existing = state.chat[i];
          break;
        }
      }
    }
    if (existing && !forceNewCard) {
      if (headline) existing.headline = headline;
      existing.step = ac.step;
      existing.updatedAt = Date.now();
    } else {
      state.chat.push({
        agentBuilder: true,
        step: ac.step,
        headline: headline || "",
        updatedAt: Date.now()
      });
    }
    draw();
  }

  function startAgentCreator(opts) {
    opts = opts || {};
    if (!state.container) {
      pendingCreateAgentOpts = opts;
      return;
    }
    loadAgentCreatorDraft();
    var ac = state.agentCreator;
    ac.active = true;
    ac.notice = "";
    ac.noticeErr = false;
    var fromSpace = sanitizeAgentSpaceLocal(opts.spaceSlug || "");
    if (fromSpace) ac.draft.space_slug = fromSpace;

    var tplList = agentCatalog().templates || AGENT_FALLBACK_CATALOG.templates;
    if (opts.templateId) {
      var matchedTpl = tplList.find(function (t) { return t.id === opts.templateId; });
      if (matchedTpl) {
        ac.draft.role_template = matchedTpl.id;
        ac.draft.name = matchedTpl.default_agent_name;
        ac.draft.goal = matchedTpl.default_goal;
        ac.draft.autonomy_tier = matchedTpl.default_tier;
        ac.draft.superpowers = matchedTpl.default_superpowers.slice();
        ac.step = "ready";
      }
    }

    var initPrompt = String(opts.initialPrompt || "").trim();
    if (initPrompt) {
      var cleaned = initPrompt.replace(/^(?:please\s+)?(?:create|build|make|design|set\s*up|new)\s+(?:me\s+)?(?:a|an|my|new)?\s*(?:personal\s+|custom\s+|ai\s+)?agent\s*(?:that\s+|to\s+|for\s+|:|-)?\s*/i, "").trim();
      if (cleaned.length >= 6) {
        ac.step = "ready";
        applyAgentCreatorEditsFromText(initPrompt, true);
        persistAgentCreatorDraft();
        pushOrRefreshAgentBuilderCard("Drafted **" + ac.draft.name + "** from your prompt. Tweak any setting below (or reply in chat), test it live, save to your account, or download `.aither-agent.json`.", true);
      } else {
        ac.step = "goal";
        pushOrRefreshAgentBuilderCard("Tell me in one plain sentence what you want this agent to take off your plate — or pick a starter below.", true);
      }
    } else if (opts.templateId) {
      persistAgentCreatorDraft();
      pushOrRefreshAgentBuilderCard("Loaded the **" + ac.draft.name + "** starter right here in chat. Customize it below or type changes like *\"rename it Nova\"* or *\"switch to Ask First\"*.", true);
    } else {
      ac.step = "goal";
      pushOrRefreshAgentBuilderCard("Let's build your agent right here in chat. Tell me what you want off your plate in plain English — or click a starter below.", true);
    }

    ensureAgentCreatorCatalog();
    loadSavedPortalAgents();
    emitWmEvent("click_create_agent", { intent: "agent_create" });
    var qEl = document.getElementById("oaw3Q");
    if (qEl) qEl.focus();
  }

  async function saveAgentBuilderToAccount() {
    var ac = state.agentCreator;
    var ctx = state.ctx || {};
    persistAgentCreatorDraft();
    if (!ctx.signedIn) {
      ac.draft.autoSaveAfterLogin = true;
      persistAgentCreatorDraft();
      ac.noticeErr = false;
      ac.notice = "Draft saved locally — sign in free to sync \"" + ac.draft.name + "\" to your openAW account (or download .aither-agent.json anytime with no login).";
      draw();
      if (typeof ctx.onSignUp === "function") ctx.onSignUp();
      return;
    }
    if (ac.saving) return;
    ac.saving = true;
    ac.notice = "";
    ac.noticeErr = false;
    draw();
    try {
      var res = await apiJson("/api/agent-portal/agents", {
        method: "POST",
        body: JSON.stringify({
          name: String(ac.draft.name || "My Agent").trim(),
          goal: String(ac.draft.goal || "").trim(),
          role_template: ac.draft.role_template || "morning-ops",
          autonomy_tier: ac.draft.autonomy_tier || "t1_morning_brief",
          superpowers: Array.isArray(ac.draft.superpowers) && ac.draft.superpowers.length ? ac.draft.superpowers : ["morning_brief"],
          space_slug: sanitizeAgentSpaceLocal(ac.draft.space_slug)
        })
      });
      if (!res.ok || !res.data || !res.data.agent) {
        ac.noticeErr = true;
        ac.notice = (res.data && res.data.error && res.data.error.message) || ("Could not save agent (HTTP " + res.status + ").");
      } else {
        ac.draft.autoSaveAfterLogin = false;
        persistAgentCreatorDraft();
        ac.noticeErr = false;
        ac.notice = "Saved \"" + res.data.agent.name + "\" to your openAW account — synced across devices and ready to download.";
        await loadSavedPortalAgents();
      }
    } catch (_) {
      ac.noticeErr = true;
      ac.notice = "Network error while saving — your draft is still safe in this browser.";
    } finally {
      ac.saving = false;
      draw();
    }
  }

  async function deleteSavedPortalAgent(id, name) {
    var ac = state.agentCreator;
    try {
      var res = await apiJson("/api/agent-portal/agents/" + encodeURIComponent(id), { method: "DELETE" });
      if (!res.ok) {
        ac.noticeErr = true;
        ac.notice = "Could not delete \"" + name + "\".";
      } else {
        ac.noticeErr = false;
        ac.notice = "Deleted \"" + name + "\" from your saved agents.";
        await loadSavedPortalAgents();
      }
    } catch (_) {
      ac.noticeErr = true;
      ac.notice = "Network error while deleting agent.";
    }
    draw();
  }

  function runAgentBuilderLiveTest() {
    var ac = state.agentCreator;
    var d = ac.draft;
    var tier = activeAgentTier();
    var allPowers = agentCatalog().superpowers || AGENT_FALLBACK_CATALOG.superpowers;
    var powerLabels = (d.superpowers || []).map(function (pid) {
      var f = allPowers.find(function (p) { return p.id === pid; });
      return f ? f.label : pid;
    });
    var testPrompt =
      'Test my new agent "' + (d.name || "My Agent") + '" (' + tier.code + ' · ' + tier.label + '). ' +
      'Goal: ' + (d.goal || "Help organize my day.") + ' ' +
      (powerLabels.length ? ('Enabled superpowers: ' + powerLabels.join(", ") + '. ') : '') +
      (d.space_slug ? ('Linked workspace: s/' + d.space_slug + '. ') : '') +
      'Respond in character as this agent with a crisp first-run greeting and 3 concrete next actions I can approve or refine right now.';
    ac.bypassNextSubmit = true;
    submitQuestion(testPrompt);
  }

  function handleAgentCreatorTurn(q) {
    var ac = state.agentCreator;
    var low = String(q || "").trim().toLowerCase();

    if (/^(cancel|exit|stop\s+creating|quit\s+builder|never\s*mind|back\s+to\s+chat|done\s+creating)\b/i.test(low)) {
      ac.active = false;
      state.chat.push({ me: q });
      state.chat.push({ text: "Exited the agent builder — you're back in normal chat. Your draft (**" + ac.draft.name + "**) stays saved locally whenever you want to pick it up." });
      draw();
      return true;
    }

    if (/^(save|save\s+(it|my\s+agent|agent|this)|persist)\b/i.test(low)) {
      state.chat.push({ me: q });
      pushOrRefreshAgentBuilderCard("Saving **" + ac.draft.name + "**…", false);
      saveAgentBuilderToAccount();
      return true;
    }

    if (/^(download|export)\b/i.test(low)) {
      state.chat.push({ me: q });
      var fname = triggerAgentJsonDownload(ac.draft);
      ac.noticeErr = false;
      ac.notice = "Downloaded " + fname + " — import anytime with `adk agent import " + fname + "` or on Aither Android / Desktop.";
      pushOrRefreshAgentBuilderCard("Exported **" + fname + "**.", false);
      return true;
    }

    if (/^(test|try|run|preview)\s*(it|this|agent|live|my\s+agent)?\b/i.test(low)) {
      runAgentBuilderLiveTest();
      return true;
    }

    if (ac.step === "goal") {
      state.chat.push({ me: q });
      ac.step = "ready";
      applyAgentCreatorEditsFromText(q, true);
      pushOrRefreshAgentBuilderCard("Got it — drafted **" + ac.draft.name + "**. Adjust the tier or superpowers below, reply with tweaks (e.g. *\"rename it Nova\"* or *\"switch to Ask First\"*), test it live, save, or download.", true);
      return true;
    }

    var changes = applyAgentCreatorEditsFromText(q, false);
    if (changes.length) {
      state.chat.push({ me: q });
      pushOrRefreshAgentBuilderCard("Updated your agent: " + changes.join(", ") + ".", true);
      return true;
    }

    // Unrelated normal question while in ready state -> gracefully exit builder so user is never trapped
    ac.active = false;
    return false;
  }

  function renderAgentBuilderCard(m) {
    var ac = state.agentCreator;
    var d = ac.draft;
    var cat = agentCatalog();
    var tpl = activeAgentTemplate();
    var tier = activeAgentTier();
    var ctx = state.ctx || {};
    var templates = cat.templates || AGENT_FALLBACK_CATALOG.templates;
    var tiers = cat.autonomy_tiers || AGENT_FALLBACK_CATALOG.autonomy_tiers;
    var powers = cat.superpowers || AGENT_FALLBACK_CATALOG.superpowers;
    var slug = sanitizeAgentSlugLocal(d.name);
    var sp = sanitizeAgentSpaceLocal(d.space_slug);
    var showStarters = ac.step === "goal";

    var h = '<div class="oaw3-agb">';
    if (m.headline) {
      h += '<div style="font-size:13.5px;line-height:1.5;color:var(--ink)">' + formatAnswerHtml(m.headline) + '</div>';
    }

    if (showStarters) {
      h += '<div class="oaw3-agb-sec">' +
        '<div class="oaw3-agb-lbl">Pick a starter (or just type what you need below)</div>' +
        '<div class="oaw3-agb-tpls">' +
          templates.map(function (t) {
            return '<button type="button" class="oaw3-agb-tpl' + (d.role_template === t.id ? ' on' : '') + '" aria-pressed="' + (d.role_template === t.id ? 'true' : 'false') + '" data-3agtpl="' + esc(t.id) + '">' +
              '<b>' + esc((t.icon || "✦") + " " + t.name) + '</b>' +
              '<span>' + esc(t.tagline || t.description || "") + '</span>' +
            '</button>';
          }).join("") +
        '</div>' +
      '</div>';
    } else {
      h += '<div class="oaw3-agb-hd">' +
        '<div class="oaw3-agb-who">' +
          '<span class="oaw3-agb-ic" aria-hidden="true">' + esc(tpl.icon || "✦") + '</span>' +
          '<div>' +
            '<span class="oaw3-agb-title">' + esc(d.name || "My Agent") + '</span>' +
            '<span class="oaw3-agb-sub">' + esc(slug + ".aither-agent.json") + ' · ' + (sp ? ('Linked to s/' + esc(sp)) : 'Personal Agent') + '</span>' +
          '</div>' +
        '</div>' +
        '<span class="oaw3-agb-badge">' + esc(tier.code + " · " + tier.label) + '</span>' +
      '</div>';

      h += '<p class="oaw3-agb-goal"><b>Goal:</b> ' + esc(d.goal || tpl.default_goal) + '</p>';

      h += '<div class="oaw3-agb-sec">' +
        '<div class="oaw3-agb-lbl">Assign to World / Space / Project</div>' +
        (function () {
          var rawWs = Array.isArray(ctx.workspaces) ? ctx.workspaces : [];
          var opts = [];
          var seen = {};
          function pushOpt(slugVal, labelVal, tagVal) {
            var k = String(slugVal || "").toLowerCase();
            if (seen[k]) return;
            seen[k] = true;
            opts.push({ slug: k, label: labelVal, tag: tagVal || (k ? ("s/" + k) : "Personal") });
          }
          pushOpt("", "Personal (All Spaces)", "Personal");
          if (sp && !rawWs.some(function (w) { return w.slug === sp; })) {
            pushOpt(sp, "s/" + sp, "s/" + sp);
          }
          var prioritized = rawWs.slice().sort(function (a, b) {
            var aj = a.joined ? 0 : 1, bj = b.joined ? 0 : 1;
            if (aj !== bj) return aj - bj;
            if (a.slug === state.slug) return -1;
            if (b.slug === state.slug) return 1;
            return String(a.name || a.slug).localeCompare(String(b.name || b.slug));
          });
          prioritized.forEach(function (w) {
            pushOpt(w.slug, (w.tag || ("s/" + w.slug)) + (w.visibility === "private" ? " 🔒" : ""), w.tag || ("s/" + w.slug));
          });
          if (opts.length === 1) {
            pushOpt("openaw", "w/openaw", "w/openaw");
            pushOpt("aitherium", "s/aitherium", "s/aitherium");
            pushOpt("occupysaas", "s/occupysaas", "s/occupysaas");
          }
          var pillsHtml = '<div class="oaw3-agb-pills" role="radiogroup" aria-label="Assign to World, Space, or Project">' +
            opts.slice(0, 6).map(function (o) {
              var on = sp === o.slug;
              return '<button type="button" class="oaw3-agb-pill' + (on ? ' on' : '') + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-3agspace="' + esc(o.slug) + '">' + esc(o.label) + '</button>';
            }).join("") +
          '</div>';
          var selHtml = opts.length > 6
            ? '<select class="oaw3-sel" data-3agspacesel="1" aria-label="All Worlds, Spaces and Projects" style="max-width:260px;margin-top:4px">' +
                opts.map(function (o) {
                  return '<option value="' + esc(o.slug) + '"' + (sp === o.slug ? ' selected' : '') + '>' + esc(o.label) + '</option>';
                }).join("") +
              '</select>'
            : '';
          return pillsHtml + selHtml;
        })() +
      '</div>';

      h += '<div class="oaw3-agb-sec">' +
        '<div class="oaw3-agb-lbl">Working Style (Autonomy Tier)</div>' +
        '<div class="oaw3-agb-pills" role="radiogroup" aria-label="Autonomy tier">' +
          tiers.map(function (tr) {
            var on = d.autonomy_tier === tr.id;
            return '<button type="button" class="oaw3-agb-pill' + (on ? ' on' : '') + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-3agtier="' + esc(tr.id) + '" title="' + esc(tr.summary || "") + '">' +
              '<span>' + esc(tr.code + " · " + tr.label) + '</span>' +
            '</button>';
          }).join("") +
        '</div>' +
      '</div>';

      h += '<div class="oaw3-agb-sec">' +
        '<div class="oaw3-agb-lbl">Superpowers</div>' +
        '<div class="oaw3-agb-pills" role="group" aria-label="Agent superpowers">' +
          powers.map(function (pw) {
            var on = (d.superpowers || []).indexOf(pw.id) !== -1;
            return '<button type="button" class="oaw3-agb-pill' + (on ? ' on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '" data-3agpower="' + esc(pw.id) + '" title="' + esc(pw.plain || pw.label) + '">' +
              '<span>' + esc((pw.icon ? pw.icon + " " : "") + pw.label) + '</span>' +
            '</button>';
          }).join("") +
        '</div>' +
      '</div>';

      h += '<div class="oaw3-agb-acts">' +
        '<button type="button" class="oaw3-btn pri" data-3agtest="1">▶ Test Live in Chat</button>' +
        '<button type="button" class="oaw3-btn" data-3agsave="1"' + (ac.saving ? ' disabled' : '') + '>' + (ac.saving ? 'Saving…' : (ctx.signedIn ? '✦ Save to Account' : '✦ Save Free (Sign In)')) + '</button>' +
        '<button type="button" class="oaw3-btn" data-3agdl="1">⬇ Download .aither-agent.json</button>' +
        '<button type="button" class="oaw3-btn" data-3agcopy="1">Copy JSON</button>' +
        (sp ? '<button type="button" class="oaw3-btn" data-3agopenws="' + esc(sp) + '">Open s/' + esc(sp) + ' Agents →</button>' : '') +
        '<button type="button" class="oaw3-btn" data-3agstarters="1">Switch Starter</button>' +
        '<a class="oaw3-msg-act" href="/docs/agents" style="text-decoration:none;margin-left:auto">s/openaw Docs ↗</a>' +
      '</div>';
    }

    if (ac.notice) {
      h += '<div class="oaw3-agb-note' + (ac.noticeErr ? ' err' : '') + '" role="status">' + esc(ac.notice) + '</div>';
    }

    if (ctx.signedIn && ac.savedAgents && ac.savedAgents.length) {
      h += '<div class="oaw3-agb-saved">' +
        '<div class="oaw3-agb-lbl">Your Saved Agents (' + ac.savedAgents.length + ')</div>' +
        ac.savedAgents.slice(0, 5).map(function (ag) {
          return '<div class="oaw3-agb-srow">' +
            '<div><b>' + esc(ag.name) + '</b> <span style="color:var(--muted)">· ' + esc(String(ag.autonomy_tier || "").replace(/_/g, " ")) + (ag.space_slug ? (' · s/' + esc(ag.space_slug)) : '') + '</span></div>' +
            '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
              '<button type="button" class="oaw3-btn" style="padding:2px 8px;font-size:11px" data-3agload="' + esc(ag.id) + '">Load</button>' +
              '<a class="oaw3-btn" style="padding:2px 8px;font-size:11px;text-decoration:none" href="' + esc(ag.download_url) + '">⬇ JSON</a>' +
              '<button type="button" class="oaw3-btn" style="padding:2px 8px;font-size:11px" data-3agdel="' + esc(ag.id) + '" data-3agdelname="' + esc(ag.name) + '">✕</button>' +
            '</div>' +
          '</div>';
        }).join("") +
      '</div>';
    }

    h += '<div class="oaw3-agb-hint" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
      '<span>' + (showStarters
        ? 'Example: <i>"Create an agent called Atlas Brief that summarizes overnight news with citations and asks before posting"</i>'
        : 'Type changes anytime: <i>"rename it Nova"</i>, <i>"set to Ask First"</i>, <i>"add web research"</i>, <i>"link to s/aitherium"</i>, or <i>"save"</i>.') +
      '</span>' +
      (showStarters ? '<a class="oaw3-msg-act" href="/docs/agents" style="text-decoration:none">Agent Docs ↗</a>' : '<button type="button" class="oaw3-msg-act" data-3agexit="1">Done creating</button>') +
    '</div>';
    h += '</div>';
    return h;
  }

  async function submitQuestion(rawQ) {
    var q = String(rawQ || "").trim();
    if (!q || state.loading) return;
    var ctx = state.ctx || {};

    if (state.agentCreator && state.agentCreator.bypassNextSubmit) {
      state.agentCreator.bypassNextSubmit = false;
    } else if (state.agentCreator && state.agentCreator.active) {
      if (handleAgentCreatorTurn(q)) return;
    } else if (/^(?:please\s+)?(?:create|build|make|design|set\s*up|new)\s+(?:me\s+)?(?:a|an|my|new)?\s*(?:personal\s+|custom\s+|ai\s+)?agent\b/i.test(q)) {
      state.chat.push({ me: q });
      startAgentCreator({ initialPrompt: q });
      return;
    }

    var preRoutePlan = planClientRouting(q, Boolean(ctx.signedIn));
    var isBrowserLinuxRoute = preRoutePlan.route === "browser-linux";

    // Fail-closed ONLY when neither a local loopback daemon nor any synced online Fleet PC is available
    if (state.compute === "local" && !isBrowserLinuxRoute) {
      await probeConnectedLocalNode();
      if (!state.localNode || !state.localNode.online) {
        state.chat.push({ me: q });
        state.chat.push({ pairPc: true, savedQ: q });
        draw();
        return;
      }
    }

    // Agent & Swarm modes require a free signed-in account — never consume a free guest Ask when prompting sign-in
    if (!ctx.signedIn && (state.mode === "agent" || state.mode === "swarm")) {
      try { sessionStorage.setItem("openaw.saved_q", q); } catch (_) {}
      state.chat.push({ me: q });
      state.chat.push({ sign: true, savedQ: q });
      draw();
      return;
    }

    if (!ctx.signedIn && state.compute !== "local" && !isBrowserLinuxRoute && state.serverQuotaLoaded && typeof state.serverQuotaRemaining === "number" && state.serverQuotaRemaining <= 0) {
      try { sessionStorage.setItem("openaw.saved_q", q); } catch (_) {}
      state.chat.push({ me: q });
      state.chat.push({ sign: true, savedQ: q });
      draw();
      return;
    }
    if (window.innerWidth <= 1080 && !isBrowserLinuxRoute) state.rightOpen = false;
    state.wide = false;
    state.chat.push({ me: q });
    state.loading = true;
    draw();

    if (isBrowserLinuxRoute) {
      await runBrowserLinuxCommand(preRoutePlan.command || q, { userLabel: q, pushUserMsg: false });
      return;
    }

    var lower = q.toLowerCase();
    if (/^(find|get|add|install)\b.*\bapp\b/.test(lower)) {
      state.loading = false;
      state.chat.push({
        text: "Opened free Workspace Apps on the right — pick any open-source app to install into " + state.wsTag + " with 1-click Undo."
      });
      openTab("Apps");
      return;
    }

    // Direct Browser-Local Self-Hosted LLM Path (Ollama / awzeal-d / llama.cpp on 127.0.0.1 — 0 bytes sent to cloud LLM!)
    var pickedByoId = String(state.chatModel || "").indexOf("byo:") === 0 ? String(state.chatModel).slice(4) : "";
    var pickedByoLlm = pickedByoId ? allByoConnectors().find(function (c) { return c.id === pickedByoId && c.kind === "llm" && c.enabled; }) : null;
    if (pickedByoLlm && pickedByoLlm.connection_mode === "browser_local" && state.mode !== "build") {
      var byoT0 = Date.now();
      var byoLanes = [];
      var byoSources = [];
      var byoCtxBlock = "";
      try {
        if (ctx.signedIn && (state.byoConnectors || []).some(function (c) { return c.enabled && c.connection_mode === "edge_https" && c.kind !== "llm"; })) {
          var ctxRes = await apiJson("/api/workspaces/" + encodeURIComponent(state.slug || "openaw") + "/connectors/context", {
            method: "POST",
            body: JSON.stringify({ query: q, ephemeral_secrets: getByoSessionSecrets() })
          });
          if (ctxRes.ok && ctxRes.data) {
            byoLanes = Array.isArray(ctxRes.data.lanes) ? ctxRes.data.lanes : [];
            byoSources = Array.isArray(ctxRes.data.citations) ? ctxRes.data.citations : [];
            byoCtxBlock = String(ctxRes.data.context_block || "");
          }
        }
        var locBase = String(pickedByoLlm.endpoint_url || "").replace(/\/+$/, "");
        var locChatUrl = /\/chat\/completions$/i.test(locBase) ? locBase : (/\/v1$/i.test(locBase) ? locBase + "/chat/completions" : locBase + "/v1/chat/completions");
        var locHdrs = { "Content-Type": "application/json", "Accept": "application/json" };
        var locSec = getByoSessionSecrets()[pickedByoLlm.id] || "";
        if (locSec && pickedByoLlm.auth_type === "bearer") locHdrs["Authorization"] = "Bearer " + locSec;
        var locRes = await fetch(locChatUrl, {
          method: "POST",
          headers: locHdrs,
          body: JSON.stringify({
            model: pickedByoLlm.model_or_resource || "llama3.3",
            messages: [
              { role: "system", content: "You are openAW's super agent harness running on the user's own self-hosted local LLM. Cite any connected [KB-1], [MCP-1], or [DB-1] sources." },
              { role: "user", content: q + byoCtxBlock }
            ]
          })
        });
        state.loading = false;
        var locElapsed = Date.now() - byoT0;
        if (!locRes.ok) {
          state.chat.push({
            text: "Your local LLM (" + pickedByoLlm.name + ") returned HTTP " + locRes.status + ". Nothing was sent to Aitherium Cloud. Verify it is running with CORS enabled (e.g. OLLAMA_ORIGINS=https://www.openaw.org ollama serve)."
          });
          draw();
          return;
        }
        var locData = await locRes.json().catch(function () { return null; });
        var locTxt = (locData && locData.choices && locData.choices[0] && locData.choices[0].message && locData.choices[0].message.content) || "";
        byoLanes.push({
          lane: "byo_local_llm",
          label: "Local LLM · " + pickedByoLlm.name,
          status: "done",
          elapsed_ms: locElapsed,
          summary: (pickedByoLlm.model_or_resource || "local") + " · 0 bytes to cloud LLM"
        });
        var locMsg = {
          text: locTxt.trim() || "Local LLM returned an empty response.",
          sources: byoSources,
          hood: {
            live: false,
            defaultOpen: false,
            elapsedMs: locElapsed,
            headline: "Direct Browser -> " + pickedByoLlm.name + " (0 bytes sent to cloud LLM)",
            reasons: ["Connected self-hosted LLM via direct 127.0.0.1 loopback"],
            lanes: byoLanes
          },
          meta: "Self-Hosted Local LLM · " + pickedByoLlm.name + " · " + locElapsed + " ms · 0 cloud LLM egress"
        };
        maybeAutoRevealArtifactFromMsg(locMsg, q);
        state.chat.push(locMsg);
        persistTurnToThread(q, locMsg);
        draw();
        return;
      } catch (locErr) {
        state.loading = false;
        state.chat.push({
          text: "Could not reach your local LLM at " + pickedByoLlm.endpoint_url + " (" + ((locErr && locErr.message) || "connection refused") + "). Nothing was sent to cloud. For Ollama, launch with: OLLAMA_ORIGINS=https://www.openaw.org ollama serve"
        });
        draw();
        return;
      }
    }

    // Connected Workspace BYO Harness Path (remote Knowledge Bases / MCP / Read-Only DBs / Remote BYO LLM)
    var hasActiveRemoteByo = ctx.signedIn && state.mode === "ask" && (
      (pickedByoLlm && pickedByoLlm.connection_mode === "edge_https") ||
      (state.byoConnectors || []).some(function (c) { return c.enabled && c.connection_mode === "edge_https"; })
    );
    if (hasActiveRemoteByo) {
      var hT0 = Date.now();
      try {
        var hRes = await apiJson("/api/ask", {
          method: "POST",
          body: JSON.stringify({
            prompt: q,
            workspace_slug: state.slug || "openaw",
            use_byo_connectors: true,
            byo_llm_id: pickedByoLlm ? pickedByoLlm.id : undefined,
            ephemeral_secrets: getByoSessionSecrets(),
            needWebSearch: Boolean(state.useWeb)
          })
        });
        if (hRes.ok && hRes.data && (hRes.data.answer || hRes.data.text)) {
          state.loading = false;
          var hMs = Date.now() - hT0;
          var hLanes = Array.isArray(hRes.data.byo_lanes) ? hRes.data.byo_lanes : [];
          var hSources = Array.isArray(hRes.data.sources) ? hRes.data.sources.slice(0, 8) : [];
          var hMsg = {
            text: cleanDisplayText(hRes.data.answer || hRes.data.text || ""),
            sources: hSources,
            hood: {
              live: false,
              defaultOpen: false,
              elapsedMs: hMs,
              headline: "BYO Super-Harness · " + hLanes.length + " connected source(s) · " + (hRes.data.engine || "openaw"),
              reasons: ["Executed against your connected Workspace tools, knowledge bases, databases, and/or LLM"],
              lanes: hLanes.length ? hLanes : [{ lane: "llm", label: "Synthesis", status: "done", elapsed_ms: hMs, summary: hRes.data.engine || "openaw" }]
            },
            meta: "openAW Super-Harness · " + (hRes.data.engine || "byo") + " · " + hMs + " ms"
          };
          maybeAutoRevealArtifactFromMsg(hMsg, q);
          state.chat.push(hMsg);
          persistTurnToThread(q, hMsg);
          draw();
          return;
        }
      } catch (_) {}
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
            state.chat.push({ pairPc: true, savedQ: q, errText: "Your paired PC returned HTTP " + lr.status + ". Nothing was sent to Aitherium Cloud." });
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
            state.chat.push({ pairPc: true, savedQ: q, errText: "Could not reach your paired PC. Nothing was sent to Aitherium Cloud." });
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
          state.hasEphemeralWork = true;
          var wfpArt = {
            id: wk.script_name || ("wfp-" + Date.now()),
            title: wk.title || "Live App",
            kind: "wfp",
            lang: "html",
            url: wk.url,
            code: "",
            createdAt: Date.now()
          };
          registerAndRevealArtifact(wfpArt, true);
          try {
            var wsFr = document.querySelector("#oaw3WsHost iframe");
            if (wsFr && wsFr.contentWindow) {
              wsFr.contentWindow.postMessage({ type: "openaw:app_deployed", workspace: state.slug, app: wk }, "*");
              wsFr.contentWindow.postMessage({ type: "openaw:dynamic_ui", workspace: state.slug, title: wk.title, url: wk.url, script_name: wk.script_name }, "*");
            }
          } catch (_) {}
          var bElapsed = Date.now() - buildT0;
          var diffInfo = bRes.data.diff && bRes.data.diff.changed_lines
            ? (" · " + bRes.data.diff.changed_lines + " lines updated")
            : "";
          var builtMsg = {
            wfpApp: wk,
            artifact: wfpArt,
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
        var realLogin = (ctx.me && ctx.me.login) || (ctx.user && ctx.user.login) || "member";
        var fromHandle = realLogin + "-twin";
        // Ensure a server thread exists before dispatching so deleting the chat cascade-deletes its A2A tasks
        if (!state.activeThreadId) {
          try {
            var preScope = "space:" + (state.wsScoped === false ? "openaw" : agentSlug);
            var preThr = await apiJson("/api/os/chat/threads", {
              method: "POST",
              body: JSON.stringify({ scope: preScope, title: q.slice(0, 60) })
            });
            if (preThr.ok && preThr.data && preThr.data.thread && preThr.data.thread.id) {
              state.activeThreadId = preThr.data.thread.id;
              state.threads.unshift(preThr.data.thread);
            }
          } catch (_) {}
        }
        // Carry recent conversation turns so Assistant remembers earlier messages in the same chat
        var agentHistory = [];
        for (var ahi = Math.max(0, state.chat.length - 10); ahi < state.chat.length - 1; ahi++) {
          var acm = state.chat[ahi];
          if (!acm) continue;
          if (acm.me) agentHistory.push({ role: "user", content: String(acm.me).slice(0, 400) });
          else if (acm.text && !acm.sign && !acm.pairPc) agentHistory.push({ role: "assistant", content: String(acm.text).slice(0, 400) });
        }
        var agentAttNote = "";
        if (state.attachments && state.attachments.length) {
          var aStaged = state.attachments.slice();
          state.attachments = [];
          agentAttNote = "\n\nAttached files:\n" + aStaged.map(function (a) {
            return "- " + String((a && a.name) || "file") + (a && a.content ? (":\n" + String(a.content).slice(0, 1200)) : "");
          }).join("\n");
        }
        var aRes = await apiJson("/api/workspaces/" + encodeURIComponent(agentSlug) + "/a2a/tasks", {
          method: "POST",
          body: JSON.stringify({
            title: q.slice(0, 150),
            input_text: q + agentAttNote,
            history: agentHistory.slice(-8),
            thread_id: state.activeThreadId || "",
            private: true,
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
              output: outTxt || ""
            });
            if (ci === 0 && outTxt) bestBody = outTxt;
          }
          var actExec = Array.isArray(aRes.data.actions_executed) ? aRes.data.actions_executed : [];
          var actSummary = actExec.length
            ? ("\n\n**Updated in Home:** " + actExec.map(function (a) { return String((a && (a.summary || a.title || a.kind)) || "updated"); }).join(" · "))
            : "";
          var isEmptyBoilerplate = function (t) {
            var clean = String(t || "").trim();
            return !clean || /^completed step\.?$/i.test(clean);
          };
          var realBody = (!isEmptyBoilerplate(bestBody) ? bestBody : "") ||
            ((steps.find(function (s) { return !isEmptyBoilerplate(s.output); }) || {}).output || "");
          var hasRealReply = Boolean(realBody || actExec.length);
          var agentAnsObj = hasRealReply
            ? {
                agentSteps: steps,
                text: (realBody || "Updated your Home.") + actSummary,
                meta: "Assistant Preview · w/" + agentSlug + " (" + hops.join(" → ") + " · " + steps.length + " A2A " + (steps.length === 1 ? "step" : "steps") + ")"
              }
            : {
                text: "The assistant timed out before returning a reply. Click Regenerate or try sending your request again.",
                meta: "Assistant Preview · retry needed"
              };
          maybeAutoRevealArtifactFromMsg(agentAnsObj, q);
          state.chat.push(agentAnsObj);
          persistTurnToThread(q, agentAnsObj);
          draw();
          return;
        }
        var errCode = (aRes.data && aRes.data.error && aRes.data.error.code) || "";
        var errMsg = (aRes.data && aRes.data.error && aRes.data.error.message) || "";
        state.chat.push({
          text: (aRes.status === 503 || errCode === "assistant_temporarily_unavailable")
            ? (errMsg || "Assistant is temporarily busy and could not finish this request. Click Regenerate to try again.")
            : ("Assistant Preview could not run in w/" + agentSlug + " (HTTP " + aRes.status + ": " + (errMsg || "check workspace twins") + ")."),
          meta: "Assistant Preview · " + (aRes.status === 503 ? "temporary error (retryable)" : ("HTTP " + aRes.status))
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
                    followStreamingAnswer(flSw);
                  } else {
                    draw();
                  }
                }
              } else if (sev.type === "artifact" && sev.artifact) {
                var srvArt = Object.assign({
                  id: sev.artifact.id || ("art_" + Date.now().toString(36)),
                  title: sev.artifact.title || q.slice(0, 60),
                  kind: sev.artifact.kind || "html",
                  lang: sev.artifact.lang || "html",
                  code: String(sev.artifact.code || sev.artifact.html || ""),
                  url: sev.artifact.url || "",
                  createdAt: Date.now()
                });
                liveSwMsg.artifact = srvArt;
                registerAndRevealArtifact(srvArt, true);
                draw();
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
            maybeAutoRevealArtifactFromMsg(liveSwMsg, q);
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
            if (swJson.artifact) liveSwMsg.artifact = swJson.artifact;
            liveSwMsg.sources = Array.isArray(swJson.sources) ? swJson.sources.slice(0, 8) : [];
            liveSwMsg.meta = "Aither Swarm (" + (swJson.lanes || []).join(" · ") + ") · " + (swJson.engine || "sovereign") + " · " + liveSwMsg.hood.elapsedMs + " ms";
            maybeAutoRevealArtifactFromMsg(liveSwMsg, q);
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
      var searchQuotaNotice = "";
      if (state.useWeb && !hasAttNow) {
        startLiveTrace(
          "AitherSearch + Streaming Synthesis",
          "Checking Surprise Cache -> live web sources -> streaming cited answer",
          [
            { lane: "cache", label: "Surprise Cache", status: "running", summary: "L1 Edge PoP -> L2 D1 -> L3 AitherStrata" },
            { lane: "aithersearch", label: "AitherSearch", status: "running", summary: "Live web + news retrieval" },
            { lane: "llm", label: "Streaming LLM", status: "running", summary: "Live token stream" }
          ]
        );
        draw();
        try {
          var recentHist = buildRecentSearchHistory(q);
          var wantCustomStream = (state.chatPersona && state.chatPersona !== "aither") || (state.chatModel && state.chatModel !== "aither-auto");
          if (!wantCustomStream) {
            var sRes = await fetch("/api/search", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json", "Accept": "text/event-stream, application/json", "X-OpenAW-CSRF": "1" },
              body: JSON.stringify({ query: q, history: recentHist, max_results: 6, synthesize: true, stream: true })
            });
            if (sRes && sRes.headers) syncQuotaFromHeaders(sRes.headers, { redraw: false });
            if (sRes && (sRes.status === 402 || sRes.status === 429)) {
              var qErr = await sRes.json().catch(function () { return null; });
              applyServerQuota(qErr, { exhausted: true, redraw: false });
              searchQuotaNotice = (qErr && qErr.error && qErr.error.message) || "You've reached today's free limit (5 web searches and 1 Deep Research per day; resets at midnight UTC).";
              stopLiveTrace();
            }
            var sCt = String((sRes && sRes.headers && sRes.headers.get("content-type")) || "").toLowerCase();
            if (sRes && sRes.ok && sRes.body && sCt.indexOf("text/event-stream") !== -1) {
              stopLiveTrace();
              var streamObj = {
                text: "",
                sources: [],
                streaming: true,
                meta: "openAW Ask · streaming…"
              };
              state.chat.push(streamObj);
              state.loading = false;
              draw();
              var srReader = sRes.body.getReader();
              var srDec = new TextDecoder();
              var srBuf = "";
              var srLastPaint = 0;
              var srDoneMeta = {};
              while (true) {
                var srChunk = await srReader.read();
                if (srChunk.done) break;
                srBuf += srDec.decode(srChunk.value, { stream: true });
                var srLines = srBuf.split("\n");
                srBuf = srLines.pop() || "";
                for (var si = 0; si < srLines.length; si++) {
                  var sLn = srLines[si].trim();
                  if (!sLn || sLn.indexOf("data:") !== 0) continue;
                  var sPayload = sLn.slice(5).trim();
                  if (!sPayload || sPayload === "[DONE]") continue;
                  try {
                    var sEv = JSON.parse(sPayload);
                    if (sEv.type === "sources" && Array.isArray(sEv.sources)) {
                      streamObj.sources = filterClientSources(sEv.sources, q).slice(0, 6);
                      draw();
                    } else if (sEv.type === "delta" && sEv.text) {
                      streamObj.text += sEv.text;
                      var srNow = Date.now();
                      if (srNow - srLastPaint > 45) {
                        srLastPaint = srNow;
                        var srFlow = document.getElementById("oaw3Flow");
                        var srBot = srFlow && srFlow.querySelector(".oaw3-streaming-body");
                        if (srBot) {
                          srBot.innerHTML = formatAnswerHtml(streamObj.text) + '<span class="oaw3-stream-cur"></span>';
                          followStreamingAnswer(srFlow);
                        } else {
                          draw();
                        }
                      }
                    } else if (sEv.type === "done") {
                      srDoneMeta = sEv;
                      if (sEv.quota) applyServerQuota(sEv.quota, { redraw: false });
                    }
                  } catch (_) {}
                }
              }
              streamObj.streaming = false;
              streamObj.text = cleanDisplayText(streamObj.text || "");
              var srElapsed = Date.now() - askT0;
              streamObj.meta = "openAW Ask" + (srDoneMeta.cached ? (" · Cache " + (srDoneMeta.cache_tier || "Edge")) : " · Live Stream") + (srDoneMeta.engine ? (" · " + srDoneMeta.engine) : "") + " · " + srElapsed + " ms";
              if (streamObj.text.trim()) {
                maybeAutoRevealArtifactFromMsg(streamObj, q);
                persistTurnToThread(q, streamObj);
                draw();
                return;
              }
              state.chat.pop();
            }
          }
          if (!searchQuotaNotice) {
          var sr = await apiJson("/api/search", {
            method: "POST",
            body: JSON.stringify({ query: q, history: recentHist, max_results: 6, synthesize: true })
          });
          stopLiveTrace();
          if (sr.status === 402 || sr.status === 429) {
            applyServerQuota(sr.data, { exhausted: true, redraw: false });
            searchQuotaNotice = (sr.data && sr.data.error && sr.data.error.message) || "You've reached today's free limit (5 web searches and 1 Deep Research per day; resets at midnight UTC).";
          } else if (sr.ok && sr.data) {
            var sd = sr.data;
            if (sd.quota) applyServerQuota(sd.quota, { redraw: false });
            var askElapsed = Date.now() - askT0;
            var sItems = sd.results || sd.web || sd.sources || sd.citations || [];
            webSources = filterClientSources(Array.isArray(sItems) ? sItems : [], q).slice(0, 5);
            var sAns = cleanDisplayText(sd.answer || sd.synthesis || sd.summary || "");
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
              maybeAutoRevealArtifactFromMsg(fastObj, q);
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
          }
        } catch (_) { stopLiveTrace(); }
      }
      if (searchQuotaNotice && !hasAttNow) {
        state.loading = false;
        var qMsg = {
          text: searchQuotaNotice + "\n\nFree beta accounts include 5 web searches and 1 Deep Research per day (resets at midnight UTC). You can still chat without web sources or connect a local model for unlimited local search.",
          sources: [],
          meta: "Daily free search limit reached (5 searches & 1 Deep Research/day)"
        };
        state.chat.push(qMsg);
        persistTurnToThread(q, qMsg);
        draw();
        return;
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
          var stagedAtts = state.attachments.slice();
          state.attachments = [];
          draw();
          var resolvedAtts = await Promise.all(stagedAtts.map(async function (a) {
            if (!a || !a.pendingFile) return a;
            var file = a.pendingFile;
            if (state.ctx && state.ctx.signedIn) {
              try {
                var fd = new FormData();
                fd.append("file", file, file.name || "file");
                fd.append("scope", "private");
                if (state.activeThreadId) fd.append("thread_id", String(state.activeThreadId));
                var upRes = await fetch("/api/me/files", {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "X-OpenAW-CSRF": "1", Accept: "application/json" },
                  body: fd
                });
                var upJson = await upRes.json().catch(function () { return null; });
                if (upRes.ok && upJson && upJson.file) {
                  var f = upJson.file;
                  return {
                    name: f.filename || file.name,
                    file_id: f.id,
                    url: f.url || f.download_url,
                    scope: "private",
                    byte_size: f.byte_size || file.size,
                    content: "[Private chat attachment (owner-only): " + (f.filename || file.name) + " (" + (f.content_type || file.type || "file") + ", " + (f.byte_size || file.size) + " bytes) at " + (f.url || "") + "]"
                  };
                }
              } catch (_) {}
            }
            return {
              name: a.name || file.name,
              byte_size: a.byte_size || file.size,
              scope: "private",
              content: "[Attached file (local only — not uploaded): " + (a.name || file.name) + " (" + (file.type || "binary") + ", " + (a.byte_size || file.size) + " bytes)]"
            };
          }));
          attContext = "\n\nAttached files (private to your account):\n" + resolvedAtts.map(function (a) {
            return "--- " + a.name + " ---\n" + String(a.content || "").slice(0, 12000);
          }).join("\n\n");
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
                        followStreamingAnswer(flLive);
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
            maybeAutoRevealArtifactFromMsg(liveMsg, q);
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
      var gRecentHist = buildRecentSearchHistory(q);
      var endpoint = (state.mode === "research" || state.mode === "agent") ? "/api/research" : "/api/search";
      if (endpoint === "/api/search") {
        var gStreamT0 = Date.now();
        var gsRes = await fetch("/api/search", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", "Accept": "text/event-stream, application/json", "X-OpenAW-CSRF": "1" },
          body: JSON.stringify({ query: q, history: gRecentHist, max_results: 6, synthesize: true, stream: true })
        });
        if (gsRes && gsRes.headers) syncQuotaFromHeaders(gsRes.headers, { redraw: false });
        if (gsRes.status === 401) {
          var gq401 = await gsRes.json().catch(function () { return null; });
          if ((gq401 && gq401.quota) || (gq401 && gq401.error && gq401.error.code === "guest_trial_exhausted")) {
            applyServerQuota(gq401, { exhausted: true, redraw: false });
          }
          state.loading = false;
          state.chat.push({ sign: true, savedQ: q });
          draw();
          return;
        }
        if (gsRes.status === 402 || gsRes.status === 429) {
          var gqErr = await gsRes.json().catch(function () { return null; });
          applyServerQuota(gqErr, { exhausted: true, redraw: false });
          state.loading = false;
          state.chat.push({
            text: ((gqErr && gqErr.error && gqErr.error.message) || "You've reached today's free limit (5 web searches and 1 Deep Research per day; resets at midnight UTC)."),
            meta: "Daily free search limit reached (5 searches & 1 Deep Research/day)"
          });
          draw();
          return;
        }
        var gsCt = String((gsRes.headers && gsRes.headers.get("content-type")) || "").toLowerCase();
        if (gsRes.ok && gsRes.body && gsCt.indexOf("text/event-stream") !== -1) {
          var gMsg = { text: "", sources: [], streaming: true, meta: "Ran on Aitherium Cloud · streaming…" };
          state.chat.push(gMsg);
          state.loading = false;
          draw();
          var gReader = gsRes.body.getReader();
          var gDec = new TextDecoder();
          var gBuf = "";
          var gPaint = 0;
          var gMeta = {};
          while (true) {
            var gCh = await gReader.read();
            if (gCh.done) break;
            gBuf += gDec.decode(gCh.value, { stream: true });
            var gLines = gBuf.split("\n");
            gBuf = gLines.pop() || "";
            for (var gi = 0; gi < gLines.length; gi++) {
              var gLn = gLines[gi].trim();
              if (!gLn || gLn.indexOf("data:") !== 0) continue;
              var gPay = gLn.slice(5).trim();
              if (!gPay || gPay === "[DONE]") continue;
              try {
                var gEv = JSON.parse(gPay);
                if (gEv.type === "sources" && Array.isArray(gEv.sources)) {
                  gMsg.sources = filterClientSources(gEv.sources, q).slice(0, 5);
                  draw();
                } else if (gEv.type === "delta" && gEv.text) {
                  gMsg.text += gEv.text;
                  var gNow = Date.now();
                  if (gNow - gPaint > 45) {
                    gPaint = gNow;
                    var gFlow = document.getElementById("oaw3Flow");
                    var gBot = gFlow && gFlow.querySelector(".oaw3-streaming-body");
                    if (gBot) {
                      gBot.innerHTML = formatAnswerHtml(gMsg.text) + '<span class="oaw3-stream-cur"></span>';
                      followStreamingAnswer(gFlow);
                    } else {
                      draw();
                    }
                  }
                } else if (gEv.type === "done") {
                  gMeta = gEv;
                  if (gEv.quota) applyServerQuota(gEv.quota, { redraw: false });
                }
              } catch (_) {}
            }
          }
          if (!ctx.signedIn && !(gMeta && gMeta.quota) && state.serverQuotaLoaded && typeof state.serverQuotaRemaining === "number") {
            state.serverQuotaRemaining = Math.max(0, state.serverQuotaRemaining - 1);
          }
          gMsg.streaming = false;
          gMsg.text = cleanDisplayText(gMsg.text || "");
          if (!gMsg.text && gMsg.sources.length) {
            gMsg.text = "Here are the top " + gMsg.sources.length + " sources found for \"" + q + "\". Open any link below for details.";
          } else if (!gMsg.text) {
            gMsg.text = "No direct results found yet — try switching to Research mode for deeper cited synthesis.";
          }
          gMsg.meta = "Ran on Aitherium Cloud" + (gMeta.cached ? " · Cache" : " · Live Stream") + " · " + (Date.now() - gStreamT0) + " ms";
          maybeAutoRevealArtifactFromMsg(gMsg, q);
          persistTurnToThread(q, gMsg);
          draw();
          return;
        }
      }
      var payload = (state.mode === "research" || state.mode === "agent")
        ? { query: q, history: gRecentHist, depth: state.depth === "standard" ? "standard" : "quick" }
        : { query: q, history: gRecentHist, max_results: 6, synthesize: true };
      var res = await apiJson(endpoint, { method: "POST", body: JSON.stringify(payload) });
      state.loading = false;
      if (res.status === 401) {
        if (endpoint === "/api/search" && ((res.data && res.data.quota) || (res.data && res.data.error && res.data.error.code === "guest_trial_exhausted"))) {
          applyServerQuota(res.data, { exhausted: true, redraw: false });
        }
        state.chat.push({ sign: true, savedQ: q });
      } else if (res.status === 402 || res.status === 429) {
        if (endpoint === "/api/search") {
          applyServerQuota(res.data, { exhausted: true, redraw: false });
        } else if (res.data && res.data.quota) {
          applyServerQuota(res.data.quota, { redraw: false });
        }
        state.chat.push({
          text: (res.data && res.data.error && res.data.error.message) || "You've reached today's free limit (5 web searches and 1 Deep Research per day; resets at midnight UTC).",
          meta: "Daily free limit reached (5 searches & 1 Deep Research/day)"
        });
      } else if (!res.ok || !res.data) {
        state.chat.push({ text: (res.data && res.data.error && res.data.error.message) || ("Search returned HTTP " + res.status + ".") });
      } else {
        var d = res.data;
        if (d.quota) {
          applyServerQuota(d.quota, { redraw: false });
        } else if (endpoint === "/api/search" && !ctx.signedIn && state.serverQuotaLoaded && typeof state.serverQuotaRemaining === "number") {
          state.serverQuotaRemaining = Math.max(0, state.serverQuotaRemaining - 1);
        }
        var ans = cleanDisplayText(d.answer || d.synthesis || d.summary || d.report || "");
        var items = filterClientSources(d.results || d.web || d.sources || d.citations || [], q);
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
          : "Ran on Aitherium Cloud";
        var chatAnsObj = {
          text: ans,
          sources: items.slice(0, 5),
          artifact: d.artifact || undefined,
          meta: runLabel + (ctxUsed.length ? " · Shared context: " + ctxUsed.slice(0, 3).join(", ") : "")
        };
        maybeAutoRevealArtifactFromMsg(chatAnsObj, q);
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
        theme: themeId,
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
    var payload = readThemeTokens();
    if (!payload) return;
    var fr = document.getElementById("oaw3CopilotFrame");
    if (fr && fr.contentWindow) {
      try { fr.contentWindow.postMessage({ type: "openaw:theme", mode: payload.mode, vars: payload.vars }, "https://studio.aitherium.com"); } catch (_) {}
    }
    var wsOsFr = document.querySelector("#oaw3WsHost iframe.oaw-os-frame");
    if (wsOsFr && wsOsFr.contentWindow) {
      var wsTier = String(wsOsFr.getAttribute("data-os-tier") || "aitheros").toLowerCase();
      var isLightMode = payload.mode === "light" || payload.surface === "papyrus" || payload.surface === "white" || payload.theme === "daylight" || /^light/i.test(String(payload.theme || ""));
      var wsTheme = isLightMode
        ? "daylight"
        : (wsTier === "homeos"
            ? "hearth"
            : ((wsTier === "uprizeos" || wsTier === "fairies" || !payload.theme || /hearth/i.test(payload.theme) || payload.theme === "dark") ? "aither" : payload.theme));
      var wsAccent = isLightMode ? "daylight" : (wsTheme === "hearth" ? "hearth" : (payload.accent === "hearth" ? "aither" : payload.accent));
      try {
        wsOsFr.contentWindow.postMessage({
          type: "openaw:theme",
          tier: wsTier,
          theme: wsTheme,
          mode: isLightMode ? "light" : (wsTheme === "hearth" ? "dark" : payload.mode),
          surface: isLightMode ? payload.surface : (wsTheme === "hearth" ? "obsidian" : payload.surface),
          accent: wsAccent,
          vars: payload.vars
        }, "https://uprize.aitherium.com");
      } catch (_) {}
    }
  }

  function renderRightPane() {
    var tab = state.activeTab || "awcopilot";
    var ctx = state.ctx || {};

    if (tab === "awcopilot" || tab === "Linux OS") {
      return "";
    }

    if (tab === "Artifact") {
      var art = state.activeArtifact;
      if (!art) {
        return '<div class="oaw3-card"><div class="oaw3-hd"><h2>Live Artifact Renderer</h2></div>' +
          '<p style="margin:0;font-size:12.5px;color:var(--muted)">Ask for an interactive HTML widget, SVG diagram, React UI, or click <b>Build App</b> — generated artifacts open here automatically for live preview and 1-click OS deployment.</p>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="oaw3-btn pri" data-3build="Build an interactive metric dashboard in Obsidian">Try Building Live App</button>' +
            '<button type="button" class="oaw3-btn" data-3tab="Workspace">Open AitherOS Workspace</button>' +
          '</div></div>';
      }
      var showPreview = state.artifactMode !== "source";
      var isWfp = art.kind === "wfp" && art.url;
      var isRunnableCode = !isWfp && (art.kind === "code" || art.lang === "python" || art.lang === "py" || art.lang === "js" || art.lang === "javascript" || art.lang === "sh" || art.lang === "bash");
      var isHtmlPreviewable = !isWfp && (art.kind === "html" || art.kind === "svg" || art.kind === "react");
      var bodyHtml = "";
      if (isWfp && showPreview) {
        var wfpSrc = art.url + (art.url.indexOf("?") === -1 ? "?t=" : "&t=") + (art.createdAt || Date.now());
        bodyHtml = '<iframe class="oaw3-frame" title="' + esc(art.title || "Live App") + '" sandbox="allow-scripts allow-forms" credentialless src="' + esc(wfpSrc) + '"></iframe>';
      } else if (isHtmlPreviewable && showPreview) {
        bodyHtml = '<iframe class="oaw3-frame" id="oaw3ArtSandbox" title="' + esc(art.title || "Live Artifact") + '" sandbox="allow-scripts allow-forms" credentialless src="/app-sandbox.html?art=' + encodeURIComponent(art.id || "1") + '"></iframe>';
      } else {
        bodyHtml = '<pre class="oaw3-art-src"><code>' + esc(art.code || ("Live Worker URL: " + (art.url || ""))) + '</code></pre>';
      }
      return '<div class="oaw3-art-wrap">' +
        '<div class="oaw3-art-bar">' +
          '<div class="oaw3-art-meta">' +
            '<b>' + esc(art.title || "Artifact") + '</b>' +
            '<span class="oaw3-art-badge">' + esc(art.lang || art.kind || "html") + '</span>' +
          '</div>' +
          '<div class="oaw3-art-acts">' +
            '<div class="oaw3-art-seg" role="group" aria-label="Artifact view mode">' +
              '<button type="button" class="' + (showPreview ? "on" : "") + '" data-3artmode="preview">Preview</button>' +
              '<button type="button" class="' + (!showPreview ? "on" : "") + '" data-3artmode="source">Source</button>' +
            '</div>' +
            (isRunnableCode ? '<button type="button" class="oaw3-btn" data-3artlinux="1">Run in awnix</button>' : '') +
            '<button type="button" class="oaw3-btn" data-3artdl="1">Download</button>' +
            '<button type="button" class="oaw3-btn pri" data-3artdeploy="1">Promote / Deploy to OS →</button>' +
          '</div>' +
        '</div>' +
        '<div class="oaw3-art-body">' + bodyHtml + '</div>' +
      '</div>';
    }

    if (tab === "AitherOne") {
      var proj = encodeURIComponent(state.slug || "aitherium");
      return '<div class="oaw3-frame-note">' +
        '<span><b>AitherOne</b> · Docs, Sheets, Slides, Tables &amp; Blog CMS for <b>w/' + esc(state.slug || "aitherium") + '</b></span>' +
        '<div style="display:flex;gap:6px"><button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3tab="Blogs">Blog CMS</button>' +
        '<a class="oaw3-btn" style="padding:3px 8px;font-size:11px;text-decoration:none" href="/one?project=' + proj + '" target="_blank" rel="noopener noreferrer">Full Page ↗</a></div>' +
      '</div>' +
      '<iframe class="oaw3-frame" title="AitherOne Office & Blog CMS" src="/one?project=' + proj + '&embed=1" allow="clipboard-read; clipboard-write"></iframe>';
    }
    if (tab === "Blogs") {
      var bProj = encodeURIComponent(state.slug || "aitherium");
      return '<div class="oaw3-frame-note">' +
        '<span><b>AitherOne Blog CMS</b> · Manage posts, drafts, media &amp; publishing</span>' +
        '<div style="display:flex;gap:6px">' +
          '<a class="oaw3-btn" style="padding:3px 8px;font-size:11px;text-decoration:none" href="/b/' + bProj + '" target="_blank" rel="noopener noreferrer">Reader ↗</a>' +
          '<a class="oaw3-btn" style="padding:3px 8px;font-size:11px;text-decoration:none" href="/blogs?site=' + bProj + '" target="_blank" rel="noopener noreferrer">Full Studio ↗</a>' +
        '</div>' +
      '</div>' +
      '<iframe class="oaw3-frame" title="AitherOne Blog CMS" src="/one?project=' + bProj + '&embed=1#blogs" allow="clipboard-read; clipboard-write"></iframe>';
    }
    if (tab === "OpenAWFeed") {
      var fSlug = String(state.slug || "").trim();
      var fPath = (fSlug && fSlug !== "openaw") ? ("/s/" + encodeURIComponent(fSlug)) : "/feed";
      var fTitle = (fSlug && fSlug !== "openaw") ? ("s/" + fSlug + " Social Hub") : "openAW Global Feed";
      return '<div class="oaw3-frame-note">' +
        '<span><b>openAW</b> · ' + esc(fTitle) + '</span>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3navmain="/feed">Main Feed</button>' +
          (fSlug && fSlug !== "openaw" ? '<button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3navmain="/s/' + esc(encodeURIComponent(fSlug)) + '">Main Space</button>' : '') +
          '<a class="oaw3-btn" style="padding:3px 8px;font-size:11px;text-decoration:none" href="' + esc(fPath) + '" target="_blank" rel="noopener noreferrer">Full Page ↗</a>' +
        '</div>' +
      '</div>' +
      '<iframe class="oaw3-frame" title="openAW Social & Feed" src="' + esc(fPath + "?embed=1") + '" allow="clipboard-read; clipboard-write"></iframe>';
    }
    if (tab === "Studio") {
      return '<iframe class="oaw3-frame" title="AitherStudio" credentialless src="https://studio.aitherium.com/studio?mode=media&workspace=' + encodeURIComponent(state.slug) + '&embed=1" allow="clipboard-read; clipboard-write; microphone; camera; fullscreen"></iframe>';
    }
    if (tab === "Desktop") {
      return '<div class="oaw3-card"><div class="oaw3-hd"><h2>AitherOS Online (awnix Linux 7)</h2></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">AitherOS Online and real in-browser awnix Linux 7 are unified inside the <b>Workspace</b> tab.</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="button" class="oaw3-btn pri" data-3tab="Workspace">Open AitherOS Workspace</button>' +
          '<a class="oaw3-btn" href="https://uprize.aitherium.com/?embed=1&tier=aitheros&mode=company&project=' + encodeURIComponent(state.slug) + '&workspace=' + encodeURIComponent(state.slug) + '" target="_blank" rel="noopener noreferrer">Open uprize.aitherium.com ↗</a>' +
        '</div></div>';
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

    if (tab === "DevDocs") {
      var originUrl = (window.location && window.location.origin) || "https://www.openaw.org";
      var mcpSnippet = JSON.stringify({ mcpServers: { openaw: { url: originUrl + "/mcp?workspace=" + encodeURIComponent(state.slug || "openaw") } } }, null, 2);
      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><h2>&lt;/&gt; Developer Docs &amp; API 3.1</h2><span class="oaw3-ws-tag">OPENAPI · MCP</span></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Build worlds, apps, awpacks, and autonomous agents on openAW — REST API 3.1, Streamable HTTP MCP, and local CLI.</p>' +
        '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
          '<a class="oaw3-btn pri" href="/developers">Full Developer Portal ↗</a>' +
          '<a class="oaw3-btn" href="/docs/agents">Agent Docs &amp; Schema ↗</a>' +
          '<a class="oaw3-btn" href="/start">5-Track Quickstart ↗</a>' +
          '<a class="oaw3-btn" href="/api/openapi.json" target="_blank" rel="noopener noreferrer">OpenAPI 3.1 JSON ↗</a>' +
        '</div>' +
      '</div>' +
      '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Streamable HTTP MCP Config</b><button type="button" class="oaw3-btn" data-3connectmodal="1">+ Connect Wizard</button></div>' +
        '<pre class="oaw3-code" tabindex="0"><code>' + esc(mcpSnippet) + '</code></pre>' +
      '</div>' +
      '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Local CLI &amp; Sovereign Stack</b></div>' +
        '<pre class="oaw3-code" tabindex="0"><code># Authenticate via RFC 8628 device flow &amp; connect workspace\nadk login &amp;&amp; adk connect w/' + esc(state.slug || "openaw") + ' --all\n\n# Or launch unified multi-harness shell\nnpx @aitherium/awsh</code></pre>' +
      '</div>';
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
      var fmtWsSz = function (n) { var b = Number(n || 0); return b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(1) + " KB" : (b / 1048576).toFixed(1) + " MB"; };
      var wsFiles = Array.isArray(state.wsFiles) ? state.wsFiles : [];
      var wsFilesHtml = wsFiles.length
        ? wsFiles.map(function (f) {
            return '<div class="oaw3-it">' +
              '<a href="' + esc(f.download_url || f.url) + '" download="' + esc(f.filename) + '" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);text-decoration:none" title="Download ' + esc(f.filename) + '">📄 ' + esc(f.filename) + '</a>' +
              '<span style="font-size:11px;color:var(--muted);flex:none">' + esc(fmtWsSz(f.byte_size)) + '</span>' +
              '<button type="button" class="oaw3-btn" style="padding:2px 7px;font-size:11px" data-3delwsfile="' + esc(f.id) + '" aria-label="Delete ' + esc(f.filename) + '">✕</button>' +
            '</div>';
          }).join("")
        : '<p style="margin:4px 0 0;font-size:12px;color:var(--muted)">No files uploaded to ' + esc(state.wsTag) + ' yet. Upload PDFs, docs, spreadsheets, code, ZIPs, or images from any phone or desktop.</p>';
      var fHtml = Object.keys(state.filePerms).map(function (f) {
        return '<label class="oaw3-it"><input type="checkbox" data-3file="' + esc(f) + '"' + (state.filePerms[f] ? " checked" : "") + '><div>' + esc(f) + '</div><span style="font-size:11.5px;color:var(--muted)">' + (state.filePerms[f] ? "Shared" : "Private") + '</span></label>';
      }).join("");
      return '<div class="oaw3-card">' +
          '<div class="oaw3-hd"><b>Workspace Files</b>' +
            '<input id="oaw3WsFileIn" type="file" multiple hidden>' +
            '<button type="button" class="oaw3-btn pri" data-3wsupload="1"' + (state.wsFileUploading ? ' disabled' : '') + '>' + (state.wsFileUploading ? 'Uploading…' : '↑ Upload File') + '</button>' +
          '</div>' +
          (state.wsFileNotice ? '<div style="font-size:12px;color:var(--accent);margin-top:4px">' + esc(state.wsFileNotice) + '</div>' : '') +
          wsFilesHtml +
        '</div>' +
        '<div class="oaw3-card"><div class="oaw3-hd"><b>Agents can read</b><span style="font-size:11.5px;color:var(--muted)">' + esc(state.wsTag) + '</span></div>' + fHtml + '</div>' +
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

    if (tab === "Decisions" || tab === "Mailbox") {
      if (!state.decisionsLoaded || state.decisionLocalStatus === "idle") {
        loadDecisionsData({ probeLocal: true });
      }
      var openCards = allOpenDecisions();
      var awaitingMail = (state.wsMailMessages || []).filter(function (m) { return m && m.triage_status === "awaiting_awdecide"; });
      var folder = state.mailboxFolder || "needs_you";
      var qFilt = String(state.mailboxQuery || "").trim().toLowerCase();
      var prioTone = function (p) {
        if (p === "critical" || p === "urgent") return "var(--danger,#F87171)";
        if (p === "high") return "var(--warn,#F59E0B)";
        return "var(--accent,#38BDF8)";
      };

      // Build unified mailbox items for active folder
      var mbItems = [];
      if (folder === "needs_you") {
        openCards.forEach(function (c) {
          mbItems.push({
            kind: "decision",
            id: c.id,
            title: c.title,
            subtitle: c.summary || c.detail || "",
            from: [c.agent, c.host || c.source].filter(Boolean).join(" · "),
            badge: c.origin === "local" ? "LOCAL PC" : "WORKSPACE",
            dotColor: prioTone(c.priority),
            card: c
          });
        });
        awaitingMail.forEach(function (m) {
          mbItems.push({
            kind: "mail",
            id: "mail:" + m.id,
            title: "[Approve Send] " + (m.subject || "(no subject)"),
            subtitle: "To: " + (m.to_addrs || "") + " — " + String(m.body_text || "").slice(0, 90),
            from: m.triage_agent ? ("@" + m.triage_agent) : (m.from_addr || "agent"),
            badge: "MAIL GATE",
            dotColor: "var(--warn,#F59E0B)",
            mail: m
          });
        });
      } else if (folder === "answered") {
        (state.wsAnsweredDecisions || []).forEach(function (c) {
          mbItems.push({
            kind: "answered",
            id: "ans:" + (c.id || c.card_id),
            title: c.title,
            subtitle: "Answered '" + (c.answer_label || c.answer_key || "done") + "' by " + (c.answered_by || "member") + (c.answer_note ? (" — " + c.answer_note) : ""),
            from: c.answered_by || "member",
            badge: "DONE",
            dotColor: "var(--ok,#38BDF8)",
            card: c
          });
        });
      } else {
        (state.wsMailMessages || []).forEach(function (m) {
          mbItems.push({
            kind: "mail",
            id: "mail:" + m.id,
            title: m.subject || "(no subject)",
            subtitle: String(m.body_text || "").replace(/\s+/g, " ").slice(0, 110),
            from: folder === "sent" ? ("To: " + (m.to_addrs || "")) : (m.from_addr || "unknown"),
            badge: m.triage_status === "awaiting_awdecide" ? "APPROVE" : (Number(m.is_read) ? "" : "UNREAD"),
            dotColor: Number(m.is_read) ? "var(--muted)" : "var(--accent,#38BDF8)",
            mail: m
          });
        });
      }

      if (qFilt) {
        mbItems = mbItems.filter(function (it) {
          var hay = (it.id + " " + it.title + " " + it.subtitle + " " + it.from + " " + it.badge).toLowerCase();
          return hay.indexOf(qFilt) !== -1;
        });
      }

      var selItem = mbItems.find(function (it) { return it.id === state.mailboxSelectedId; }) || mbItems[0] || null;
      if (selItem && selItem.id !== state.mailboxSelectedId) state.mailboxSelectedId = selItem.id;
      var needsCount = openCards.length + Number((state.wsMailCounts && state.wsMailCounts.awaiting_awdecide) || 0);
      var inboxCount = Number((state.wsMailCounts && state.wsMailCounts.inbox) || 0);
      var unreadMailCount = Number((state.wsMailCounts && state.wsMailCounts.unread) || 0);
      var draftsCount = Number((state.wsMailCounts && state.wsMailCounts.drafts) || 0);
      var sentCount = Number((state.wsMailCounts && state.wsMailCounts.sent) || 0);
      var ansCount = (state.wsAnsweredDecisions || []).length;
      var mbAddr = (state.wsMailboxInfo && state.wsMailboxInfo.address) || ((state.slug || "openaw") + "@openaw.org");

      var localBadge = state.decisionLocalStatus === "connected"
        ? ('<span style="font:600 10.5px var(--mono,monospace);color:var(--ok,#38BDF8)">● Local PC (' + state.decisionLocalCount + ')</span>')
        : (state.decisionLocalEnabled
          ? '<span style="font:600 10.5px var(--mono,monospace);color:var(--muted)">○ Local PC offline</span>'
          : '<span style="font:600 10.5px var(--mono,monospace);color:var(--muted)">Local PC paused</span>');

      var composeHtml = state.mailboxComposeOpen
        ? '<div class="oaw3-card" style="border-color:var(--accent)">' +
            '<div class="oaw3-hd"><b>Compose Email · ' + esc(mbAddr) + '</b><button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3mbcompose="0">Cancel</button></div>' +
            '<input id="oaw3MbTo" type="email" value="' + esc(state.mailboxComposeTo || "") + '" placeholder="To (e.g. partner@company.com)" style="width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12.5px">' +
            '<input id="oaw3MbSubj" type="text" value="' + esc(state.mailboxComposeSubj || "") + '" placeholder="Subject" style="width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12.5px">' +
            '<textarea id="oaw3MbBody" rows="4" placeholder="Write your message..." style="width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12.5px;resize:vertical">' + esc(state.mailboxComposeBody || "") + '</textarea>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="oaw3-btn pri" data-3mbsend="0">Send Email</button>' +
              '<button type="button" class="oaw3-btn" data-3mbsend="1">Save Draft</button>' +
            '</div>' +
          '</div>'
        : "";

      var newCardFormHtml = state.decisionAddOpen
        ? '<div class="oaw3-card" style="border-color:var(--accent)">' +
            '<div class="oaw3-hd"><b>New Workspace Decision Card</b><button type="button" class="oaw3-btn" style="padding:3px 8px;font-size:11px" data-3decadd="0">Cancel</button></div>' +
            '<input id="oaw3DecNewTitle" type="text" placeholder="Decision question (e.g. Approve production release?)" style="width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12.5px">' +
            '<textarea id="oaw3DecNewSummary" rows="2" placeholder="Context, facts, or impact summary..." style="width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12px;resize:vertical"></textarea>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<select id="oaw3DecNewPrio" style="padding:6px 8px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12px"><option value="high">High priority</option><option value="normal" selected>Normal</option><option value="critical">Critical</option><option value="low">Low</option></select>' +
              '<input id="oaw3DecNewOpts" type="text" value="Approve, Deny" placeholder="Comma-separated options" style="flex:1;min-width:140px;padding:6px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12px">' +
              '<button type="button" class="oaw3-btn pri" data-3deccreate="1">Create Card</button>' +
            '</div>' +
          '</div>'
        : "";

      var tokenBoxHtml = state.decisionLocalTokenOpen
        ? '<div class="oaw3-card" style="border-color:var(--accent)">' +
            '<div class="oaw3-hd"><b>Local Harness Token (Tab-Only Memory)</b><button type="button" class="oaw3-btn" style="padding:2px 7px;font-size:11px" data-3dectokopen="0">Close</button></div>' +
            '<p style="margin:0;font-size:11.5px;color:var(--muted)">Paste <code>~/.aither/harness_token</code> to submit answers directly to <code>127.0.0.1:8362</code> from your browser. Stored only in <code>sessionStorage</code> — never sent to openAW servers.</p>' +
            '<div style="display:flex;gap:6px">' +
              '<input id="oaw3DecTokIn" type="password" value="' + esc(getLocalHarnessToken()) + '" placeholder="harness_token..." style="flex:1;padding:6px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12px">' +
              '<button type="button" class="oaw3-btn pri" data-3dectoksave="1">Save</button>' +
            '</div>' +
          '</div>'
        : "";

      var listHtml = mbItems.length
        ? '<div class="oaw3-mb-list">' +
            mbItems.map(function (it) {
              var isSel = selItem && selItem.id === it.id;
              return '<button type="button" class="oaw3-mb-row' + (isSel ? ' on' : '') + '" data-3mbsel="' + esc(it.id) + '">' +
                '<div class="oaw3-mb-row-top">' +
                  '<span class="oaw3-mb-dot" style="background:' + it.dotColor + '"></span>' +
                  '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(it.from) + '</span>' +
                  (it.badge ? '<span style="color:var(--accent)">' + esc(it.badge) + '</span>' : '') +
                '</div>' +
                '<div class="oaw3-mb-row-sub">' + esc(it.title) + '</div>' +
                (it.subtitle ? '<div class="oaw3-mb-row-snip">' + esc(it.subtitle) + '</div>' : '') +
              '</button>';
            }).join("") +
          '</div>'
        : '<div class="oaw3-card" style="text-align:center;padding:18px 12px">' +
            '<b>' + (folder === "needs_you" ? 'Inbox zero — nothing waiting on you' : ('No messages in ' + esc(folder))) + '</b>' +
            '<p style="margin:4px 0 8px;font-size:12px;color:var(--muted)">' +
              (folder === "needs_you"
                ? ('Pending Decision Cards from ' + esc(state.wsTag) + ', local AitherDesk (127.0.0.1:47931), and outbound mail approvals appear here.')
                : ('Workspace mailbox address: ' + esc(mbAddr) + '. Inbound mail & agent drafts land here.')) +
            '</p>' +
            '<div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap">' +
              '<button type="button" class="oaw3-btn pri" data-3decrefresh="1">Refresh Mailbox</button>' +
              (ctx.signedIn && folder === "inbox" ? '<button type="button" class="oaw3-btn" data-3mbinboundtest="1">Send Test Inbound</button>' : '') +
              (ctx.signedIn && folder !== "needs_you" ? '<button type="button" class="oaw3-btn" data-3mbcompose="1">+ Compose</button>' : '') +
            '</div>' +
          '</div>';

      var readerHtml = "";
      if (selItem && selItem.kind === "decision" && selItem.card) {
        var curCard = selItem.card;
        var isBusy = state.decisionBusyId === curCard.id;
        var optsHtml = (curCard.options && curCard.options.length)
          ? '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:2px">' +
              curCard.options.map(function (o) {
                var lbl = String(o.label || o.key || "").trim();
                return '<button type="button" class="oaw3-btn' + (o.recommended ? ' pri' : '') + '" data-3decans="' + esc(curCard.id) + '" data-3deckey="' + esc(o.key || "") + '" data-3declbl="' + esc(lbl) + '" title="' + esc(o.consequence || "") + '"' + (isBusy ? ' disabled' : '') + '>' + (o.recommended ? '★ ' : '') + esc(lbl) + '</button>';
              }).join("") +
            '</div>'
          : "";
        var factsHtml = (curCard.facts && curCard.facts.length)
          ? '<div style="display:flex;flex-direction:column;gap:3px;padding:8px 10px;border-radius:8px;background:var(--paper);border:1px solid var(--line);font:11.5px/1.4 var(--mono,monospace);color:var(--muted)">' +
              curCard.facts.slice(0, 8).map(function (f) { return '<div>• ' + esc(String(f).slice(0, 260)) + '</div>'; }).join("") +
            '</div>'
          : "";
        readerHtml = '<div class="oaw3-card" style="gap:10px">' +
          '<div class="oaw3-hd" style="gap:6px">' +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">' +
              '<span style="font:700 10px var(--mono,monospace);padding:2px 6px;border-radius:5px;border:1px solid ' + prioTone(curCard.priority) + ';color:' + prioTone(curCard.priority) + ';text-transform:uppercase">' + esc(curCard.priority || "normal") + '</span>' +
              '<span style="font:600 10.5px var(--mono,monospace);color:var(--muted)">' + esc([curCard.agent, curCard.host || curCard.source, curCard.id].filter(Boolean).join(" · ")) + '</span>' +
            '</div>' +
            '<span style="font:600 10px var(--mono,monospace);color:var(--accent)">' + (curCard.origin === "local" ? "LOCAL DESK" : "WORKSPACE") + '</span>' +
          '</div>' +
          '<div style="font-size:14px;font-weight:700;color:var(--ink);line-height:1.35">' + esc(curCard.title) + '</div>' +
          (curCard.summary && curCard.summary !== curCard.title ? '<div style="font-size:12.5px;color:var(--muted);line-height:1.48">' + esc(curCard.summary) + '</div>' : '') +
          factsHtml +
          optsHtml +
          '<div style="display:flex;gap:6px;padding-top:6px;border-top:1px solid var(--line)">' +
            '<input id="oaw3DecReplyIn" type="text" placeholder="Reply, ask why, or steer this card…" style="flex:1;min-width:0;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12.5px">' +
            '<button type="button" class="oaw3-btn pri" data-3decreply="' + esc(curCard.id) + '"' + (isBusy ? ' disabled' : '') + '>Send</button>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px">' +
            '<button type="button" class="oaw3-btn pri" data-3decfix="' + esc(curCard.id) + '">Fix with Aither</button>' +
            '<button type="button" class="oaw3-btn" data-3decsnooze="' + esc(curCard.id) + '">Snooze 15m</button>' +
            '<button type="button" class="oaw3-btn" data-3deccopy="' + esc(curCard.id) + '">Copy</button>' +
            (curCard.origin === "local" ? '<button type="button" class="oaw3-btn" data-3dectokopen="1">' + (getLocalHarnessToken() ? 'Harness Token ✓' : 'Link :8362 Token') + '</button>' : '') +
          '</div>' +
        '</div>';
      } else if (selItem && selItem.kind === "mail" && selItem.mail) {
        var mm = selItem.mail;
        var isGate = mm.triage_status === "awaiting_awdecide";
        readerHtml = '<div class="oaw3-card" style="gap:10px">' +
          '<div class="oaw3-hd" style="gap:6px">' +
            '<div style="min-width:0"><b style="font-size:14px">' + esc(mm.subject || "(no subject)") + '</b></div>' +
            (isGate ? '<span style="font:700 10px var(--mono,monospace);padding:2px 6px;border-radius:5px;border:1px solid var(--warn,#F59E0B);color:var(--warn,#F59E0B)">AWDECIDE GATE</span>' : '') +
          '</div>' +
          '<div style="font:11.5px/1.45 var(--mono,monospace);color:var(--muted);padding:7px 9px;border-radius:8px;background:var(--paper);border:1px solid var(--line)">' +
            '<div>From: ' + esc(mm.from_addr || "unknown") + '</div>' +
            '<div>To: ' + esc(mm.to_addrs || mbAddr) + '</div>' +
            (mm.created_at ? '<div>Date: ' + esc(mm.created_at) + '</div>' : '') +
            (mm.triage_summary ? '<div style="color:var(--accent);margin-top:3px">Triage: ' + esc(mm.triage_summary) + '</div>' : '') +
          '</div>' +
          '<div style="font-size:12.5px;line-height:1.55;color:var(--ink);white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto">' + esc(mm.body_text || "(empty body)") + '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:6px;border-top:1px solid var(--line)">' +
            (isGate ? '<button type="button" class="oaw3-btn pri" data-3mbapprove="' + esc(mm.id) + '">Approve &amp; Send</button>' : '') +
            '<button type="button" class="oaw3-btn pri" data-3mbreply="' + esc(mm.id) + '">Reply</button>' +
            '<button type="button" class="oaw3-btn" data-3mbask="' + esc(mm.id) + '">Ask Aither</button>' +
            '<button type="button" class="oaw3-btn" data-3mbtotask="' + esc(mm.id) + '">→ Task</button>' +
            (mm.folder !== "archived" ? '<button type="button" class="oaw3-btn" data-3mbarchive="' + esc(mm.id) + '">Archive</button>' : '') +
          '</div>' +
        '</div>';
      } else if (selItem && selItem.kind === "answered" && selItem.card) {
        var ac = selItem.card;
        readerHtml = '<div class="oaw3-card" style="gap:8px">' +
          '<div class="oaw3-hd"><b>' + esc(ac.title) + '</b><span style="font:700 10px var(--mono,monospace);color:var(--ok,#38BDF8)">ANSWERED</span></div>' +
          '<div style="font-size:12.5px;color:var(--muted)">' + esc(ac.summary || "") + '</div>' +
          '<div style="font:11.5px/1.45 var(--mono,monospace);padding:8px 10px;border-radius:8px;background:var(--paper);border:1px solid var(--line);color:var(--ink)">' +
            'Choice: <b>' + esc(ac.answer_label || ac.answer_key || "answered") + '</b> · By: ' + esc(ac.answered_by || "member") +
            (ac.answer_note ? ('<br>Note: ' + esc(ac.answer_note)) : '') +
          '</div>' +
        '</div>';
      }

      return '<div class="oaw3-mb-wrap">' +
        '<div class="oaw3-card" style="gap:8px">' +
          '<div class="oaw3-hd"><h2>Aither Action Desk · Mailbox</h2>' + localBadge + '</div>' +
          '<div class="oaw3-mb-folders">' +
            '<button type="button" class="oaw3-mb-ftab' + (folder === "needs_you" ? ' on' : '') + '" data-3mbfolder="needs_you">Needs You <span class="oaw3-mb-cnt">' + needsCount + '</span></button>' +
            '<button type="button" class="oaw3-mb-ftab' + (folder === "inbox" ? ' on' : '') + '" data-3mbfolder="inbox">Inbox <span class="oaw3-mb-cnt">' + (unreadMailCount || inboxCount) + '</span></button>' +
            '<button type="button" class="oaw3-mb-ftab' + (folder === "drafts" ? ' on' : '') + '" data-3mbfolder="drafts">Drafts <span class="oaw3-mb-cnt">' + draftsCount + '</span></button>' +
            '<button type="button" class="oaw3-mb-ftab' + (folder === "sent" ? ' on' : '') + '" data-3mbfolder="sent">Sent <span class="oaw3-mb-cnt">' + sentCount + '</span></button>' +
            '<button type="button" class="oaw3-mb-ftab' + (folder === "answered" ? ' on' : '') + '" data-3mbfolder="answered">Answered <span class="oaw3-mb-cnt">' + ansCount + '</span></button>' +
            '<button type="button" class="oaw3-mb-ftab' + (folder === "archived" ? ' on' : '') + '" data-3mbfolder="archived">Archive</button>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">' +
            '<input id="oaw3MbSearch" type="search" value="' + esc(state.mailboxQuery || "") + '" placeholder="Filter mailbox (' + esc(mbAddr) + ')…" style="flex:1;min-width:130px;padding:5px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12px">' +
            '<button type="button" class="oaw3-btn" style="padding:4px 8px" data-3decrefresh="1" title="Refresh Mailbox">↻</button>' +
            '<button type="button" class="oaw3-btn" style="padding:4px 8px" data-3declocaltoggle="1">' + (state.decisionLocalEnabled ? 'Local PC: ON' : 'Local PC: OFF') + '</button>' +
            (ctx.signedIn ? '<button type="button" class="oaw3-btn" style="padding:4px 8px" data-3decadd="1">+ Card</button>' : '') +
            (ctx.signedIn ? '<button type="button" class="oaw3-btn pri" style="padding:4px 9px" data-3mbcompose="1">+ Compose</button>' : '') +
          '</div>' +
          (state.decisionNotice ? '<div style="font-size:12px;color:var(--accent);padding:6px 9px;border-radius:8px;background:var(--accent-soft,rgba(56,189,248,.12))">' + esc(state.decisionNotice) + '</div>' : '') +
        '</div>' +
        composeHtml +
        newCardFormHtml +
        tokenBoxHtml +
        '<div class="oaw3-mb-split">' +
          listHtml +
          (readerHtml ? ('<div class="oaw3-mb-pane">' + readerHtml + '</div>') : '') +
        '</div>' +
      '</div>';
    }

    if (tab === "Connectors") {
      if (!state.connectorsLoaded) loadConnectorsData();
      var byoAll = allByoConnectors();
      var byoKindFilter = state.byoFilter || "all";
      var filteredByo = byoAll.filter(function (c) { return byoKindFilter === "all" || c.kind === byoKindFilter; });
      var presets = (state.byoPresets && state.byoPresets.length) ? state.byoPresets : [
        { id: "ollama-local", kind: "llm", adapter: "ollama_local", connection_mode: "browser_local", name: "Ollama (Local PC)", default_endpoint: "http://127.0.0.1:11434/v1", default_resource: "llama3.3", auth_type: "none", secret_storage: "none", read_only: true, privacy_badge: "0 bytes to cloud LLM", cli_hint: "OLLAMA_ORIGINS=https://www.openaw.org ollama serve" },
        { id: "awzeal-local", kind: "llm", adapter: "awzeal_local", connection_mode: "browser_local", name: "AitherZeal / llama.cpp (Local)", default_endpoint: "http://127.0.0.1:8126/v1", default_resource: "aitherzeal-35b", auth_type: "none", secret_storage: "none", read_only: true, privacy_badge: "0 bytes to cloud LLM", cli_hint: "adk bonsai-local" },
        { id: "remote-openai-llm", kind: "llm", adapter: "openai_compat", connection_mode: "edge_https", name: "Self-Hosted vLLM / LiteLLM (HTTPS)", default_endpoint: "https://llm.example.com/v1", default_resource: "default", auth_type: "bearer", secret_storage: "encrypted_vault", read_only: true, privacy_badge: "AES-256-GCM or browser-only key" },
        { id: "remote-mcp", kind: "mcp", adapter: "streamable_http", connection_mode: "edge_https", name: "Self-Hosted MCP Server (HTTPS)", default_endpoint: "https://mcp.example.com/mcp", default_resource: "", auth_type: "bearer", secret_storage: "encrypted_vault", read_only: true, privacy_badge: "Read-only allowlist" },
        { id: "http-rag-kb", kind: "knowledge", adapter: "http_rag", connection_mode: "edge_https", name: "Knowledge Base / RAG API", default_endpoint: "https://kb.example.com/api/search", default_resource: "default", auth_type: "bearer", secret_storage: "encrypted_vault", read_only: true, privacy_badge: "Grounded [KB-1] citations" },
        { id: "postgrest-db", kind: "database", adapter: "postgrest", connection_mode: "edge_https", name: "Read-Only Postgres (PostgREST)", default_endpoint: "https://db.example.com/rest/v1", default_resource: "", auth_type: "bearer", secret_storage: "encrypted_vault", read_only: true, privacy_badge: "Read-only GET" },
        { id: "http-sql-db", kind: "database", adapter: "http_sql", connection_mode: "edge_https", name: "Read-Only HTTP SQL Gateway", default_endpoint: "https://sql.example.com/query", default_resource: "main", auth_type: "bearer", secret_storage: "encrypted_vault", read_only: true, privacy_badge: "SELECT / WITH only" },
        { id: "adk-private-db", kind: "database", adapter: "mcp_db", connection_mode: "adk_tunnel", name: "Private LAN / VPC Bridge (adk)", default_endpoint: "adk://local/database", default_resource: "postgres", auth_type: "bearer", secret_storage: "none", read_only: true, privacy_badge: "Zero open ports · creds stay local", cli_hint: "adk up --fleet-agent" }
      ];
      var activePreset = presets.find(function (p) { return p.id === state.byoPresetId; }) || presets[0];
      var kindLabel = function (k) { return k === "llm" ? "LLM" : k === "mcp" ? "MCP" : k === "knowledge" ? "KB" : "DB"; };
      var byoRows = filteredByo.map(function (c) {
        var dot = !c.enabled ? "var(--muted)" : (c.last_probe_ok === true ? "var(--ok,#38BDF8)" : (c.last_probe_ok === false ? "var(--danger,#F87171)" : "var(--accent,#38BDF8)"));
        var modeBadge = c.connection_mode === "browser_local" ? "Direct 127.0.0.1 · 0 cloud egress" : (c.connection_mode === "adk_tunnel" ? "adk tunnel · 0 open ports" : (c.secret_storage === "browser_only" ? "Browser-only key" : (c.has_secret ? ("Encrypted " + (c.secret_hint || "")) : "HTTPS")));
        var roBadge = c.read_only ? " · Read-only" : " · Read/Write";
        var sub = (c.endpoint_url || "") + (c.model_or_resource ? (" · " + c.model_or_resource) : "") + " · " + modeBadge + roBadge + (c.last_probe_note ? (" — " + c.last_probe_note) : "");
        var isProbing = state.byoProbingId === c.id;
        return '<div class="oaw3-conn-card">' +
          '<span class="oaw3-sq" style="background:' + dot + '"></span>' +
          '<div><b>[' + esc(kindLabel(c.kind)) + '] ' + esc(c.name) + '</b><span>' + esc(sub) + '</span></div>' +
          '<div style="display:flex;gap:5px;flex:none;flex-wrap:wrap">' +
            '<button type="button" class="oaw3-btn" data-3byoprobe="' + esc(c.id) + '">' + (isProbing ? "Probing…" : "Probe") + '</button>' +
            '<button type="button" class="oaw3-btn' + (c.enabled ? " pri" : "") + '" data-3byotoggle="' + esc(c.id) + '">' + (c.enabled ? "On" : "Off") + '</button>' +
            '<button type="button" class="oaw3-btn" data-3byorm="' + esc(c.id) + '">Remove</button>' +
          '</div>' +
        '</div>';
      }).join("");

      var addFormHtml = state.byoAddOpen
        ? '<div class="oaw3-card" style="gap:9px">' +
            '<div class="oaw3-hd"><b>Connect Self-Hosted LLM, MCP, KB or Database</b><button type="button" class="oaw3-btn" data-3byoopen="0">Cancel</button></div>' +
            '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
              presets.map(function (p) {
                return '<button type="button" class="oaw3-depth' + (p.id === activePreset.id ? " on" : "") + '" data-3byopreset="' + esc(p.id) + '">' + esc(p.name) + '</button>';
              }).join("") +
            '</div>' +
            (activePreset.cli_hint ? '<div style="font-size:11.5px;color:var(--muted)">Host command: <code>' + esc(activePreset.cli_hint) + '</code></div>' : '') +
            '<div class="oaw3-opt-row"><label for="oaw3ByoKind">Type</label><select class="oaw3-sel" id="oaw3ByoKind">' +
              '<option value="llm"' + (activePreset.kind === "llm" ? " selected" : "") + '>Self-Hosted LLM</option>' +
              '<option value="mcp"' + (activePreset.kind === "mcp" ? " selected" : "") + '>MCP Tool Server</option>' +
              '<option value="knowledge"' + (activePreset.kind === "knowledge" ? " selected" : "") + '>Knowledge Base / RAG</option>' +
              '<option value="database"' + (activePreset.kind === "database" ? " selected" : "") + '>Database (Read-Only)</option>' +
            '</select></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoMode">Connection</label><select class="oaw3-sel" id="oaw3ByoMode">' +
              '<option value="browser_local"' + (activePreset.connection_mode === "browser_local" ? " selected" : "") + '>Direct Browser 127.0.0.1 (0 cloud egress)</option>' +
              '<option value="edge_https"' + (activePreset.connection_mode === "edge_https" ? " selected" : "") + '>Remote HTTPS (SSRF-guarded)</option>' +
              '<option value="adk_tunnel"' + (activePreset.connection_mode === "adk_tunnel" ? " selected" : "") + '>Outbound adk Tunnel (0 open ports)</option>' +
            '</select></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoAdapter">Adapter</label><select class="oaw3-sel" id="oaw3ByoAdapter">' +
              '<option value="ollama_local"' + (activePreset.adapter === "ollama_local" ? " selected" : "") + '>Ollama (OpenAI-compat)</option>' +
              '<option value="awzeal_local"' + (activePreset.adapter === "awzeal_local" ? " selected" : "") + '>AitherZeal / llama.cpp</option>' +
              '<option value="openai_compat"' + (activePreset.adapter === "openai_compat" ? " selected" : "") + '>OpenAI / vLLM / LiteLLM</option>' +
              '<option value="anthropic"' + (activePreset.adapter === "anthropic" ? " selected" : "") + '>Anthropic Messages API</option>' +
              '<option value="streamable_http"' + (activePreset.adapter === "streamable_http" ? " selected" : "") + '>Streamable HTTP MCP</option>' +
              '<option value="stdio_bridge"' + (activePreset.adapter === "stdio_bridge" ? " selected" : "") + '>Local stdio MCP via adk</option>' +
              '<option value="http_rag"' + (activePreset.adapter === "http_rag" ? " selected" : "") + '>Generic HTTP RAG / Search</option>' +
              '<option value="meilisearch"' + (activePreset.adapter === "meilisearch" ? " selected" : "") + '>Meilisearch Index</option>' +
              '<option value="qdrant"' + (activePreset.adapter === "qdrant" ? " selected" : "") + '>Qdrant Collection</option>' +
              '<option value="postgrest"' + (activePreset.adapter === "postgrest" ? " selected" : "") + '>Postgres / Supabase (PostgREST)</option>' +
              '<option value="http_sql"' + (activePreset.adapter === "http_sql" ? " selected" : "") + '>Read-Only HTTP SQL Gateway</option>' +
              '<option value="mcp_db"' + (activePreset.adapter === "mcp_db" ? " selected" : "") + '>Private DB via MCP / adk</option>' +
            '</select></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoName">Name</label><input class="oaw3-sel" style="flex:1" id="oaw3ByoName" value="' + esc(activePreset.name || "") + '" placeholder="e.g. Home Ollama or Company KB"></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoUrl">Endpoint</label><input class="oaw3-sel" style="flex:1" id="oaw3ByoUrl" value="' + esc(activePreset.default_endpoint || "") + '" placeholder="http://127.0.0.1:11434/v1 or https://..."></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoRes">Model / Index</label><input class="oaw3-sel" style="flex:1" id="oaw3ByoRes" value="' + esc(activePreset.default_resource || "") + '" placeholder="llama3.3 / docs / users_ro (optional)"></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoAuth">Auth</label><select class="oaw3-sel" id="oaw3ByoAuth">' +
              '<option value="none"' + (activePreset.auth_type === "none" ? " selected" : "") + '>None (local loopback)</option>' +
              '<option value="bearer"' + (activePreset.auth_type === "bearer" ? " selected" : "") + '>Bearer Token</option>' +
              '<option value="api_key_header"' + (activePreset.auth_type === "api_key_header" ? " selected" : "") + '>X-API-Key Header</option>' +
            '</select></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoStorage">Key Custody</label><select class="oaw3-sel" id="oaw3ByoStorage">' +
              '<option value="browser_only"' + (activePreset.secret_storage !== "encrypted_vault" ? " selected" : "") + '>Browser-only (zero server storage)</option>' +
              '<option value="encrypted_vault"' + (activePreset.secret_storage === "encrypted_vault" ? " selected" : "") + '>Workspace AES-256-GCM Vault</option>' +
            '</select></div>' +
            '<div class="oaw3-opt-row"><label for="oaw3ByoSecret">Secret / Key</label><input class="oaw3-sel" style="flex:1" id="oaw3ByoSecret" type="password" autocomplete="off" placeholder="Optional — never echoed back"></div>' +
            '<label class="oaw3-it" style="padding:2px 0"><input type="checkbox" id="oaw3ByoRo" checked><div><b>Read-only lock</b> <span style="font-size:11.5px;color:var(--muted)">(blocks mutating MCP tools &amp; write SQL)</span></div></label>' +
            '<button type="button" class="oaw3-btn pri" data-3byosave="1">Save &amp; Probe Connector</button>' +
          '</div>'
        : '';

      var d1McpList = Array.isArray(state.workspaceMcpServers) ? state.workspaceMcpServers : [];
      var mcpRows = d1McpList.map(function (srv) {
        var probed = srv.last_probe_ok === 1 || srv.last_probe_ok === 0 || Boolean(srv.last_probe_note);
        var okDot = srv.built_in ? "var(--ok,#38BDF8)" : (probed ? (srv.last_probe_ok ? "var(--ok,#38BDF8)" : "var(--danger,#F87171)") : "var(--warn,#F59E0B)");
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

      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><h2>Connect Your Own Stack</h2><button type="button" class="oaw3-btn pri" data-3byoopen="' + (state.byoAddOpen ? "0" : "1") + '">' + (state.byoAddOpen ? "Close" : "+ Connect Self-Hosted") + '</button></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Self-host your own <b>LLMs</b> (Ollama, vLLM, AitherZeal), <b>MCP servers</b>, <b>Knowledge Bases</b>, and <b>read-only Databases</b>. openAW acts as your secure super agent harness — direct <code>127.0.0.1</code> loopback (0 cloud egress), outbound-only <code>adk</code> tunnel (zero open ports), or AES-256-GCM HTTPS.</p>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          [["all", "All (" + byoAll.length + ")"], ["llm", "LLMs"], ["mcp", "MCP"], ["knowledge", "Knowledge"], ["database", "Databases"]].map(function (pair) {
            return '<button type="button" class="oaw3-depth' + (byoKindFilter === pair[0] ? " on" : "") + '" data-3byofilter="' + pair[0] + '">' + esc(pair[1]) + '</button>';
          }).join("") +
        '</div>' +
        (state.byoNotice ? '<div style="font-size:12px;color:var(--accent)">' + esc(state.byoNotice) + '</div>' : '') +
      '</div>' +
      addFormHtml +
      '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Connected Self-Hosted Stack</b><span style="font-size:11px;color:var(--muted)">' + esc(state.wsTag) + '</span></div>' +
        (byoRows || '<p style="margin:0;font-size:12px;color:var(--muted)">No self-hosted connectors yet. Click <b>+ Connect Self-Hosted</b> to attach local Ollama (0 bytes to cloud), a private MCP server, a RAG knowledge base, or a read-only database.</p>') +
      '</div>' +
      '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Zero-Open-Port Bridge (Private LAN / VPC)</b><span style="font-size:11px;color:var(--muted)">Outbound-only</span></div>' +
        '<p style="margin:0;font-size:12px;color:var(--muted)">Keep database passwords, Obsidian notes, and stdio MCP servers behind your firewall. Run one command on your host:</p>' +
        '<code class="oaw3-code">adk up --fleet-agent\n# Connects local LLMs, stdio MCP, docs &amp; read-only DB adapters with zero open inbound ports</code>' +
      '</div>' +
      '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Built-in &amp; Legacy Workspace MCP Servers</b><span style="font-size:11px;color:var(--muted)">Streamable HTTP</span></div>' +
        (mcpRows || '<p style="margin:0;font-size:12px;color:var(--muted)">Built-in openAW MCP is ready at <code>https://www.openaw.org/mcp</code>.</p>') +
      '</div>';
    }

    if (tab === "Build") {
      var pcStatus = state.localNode && state.localNode.online
        ? '<span style="color:var(--ok);font-weight:600">Connected (' + esc(state.localNode.name || "Local PC") + ')</span>'
        : '<span style="color:var(--muted)">Not connected yet</span>';
      return '<div class="oaw3-card">' +
        '<div class="oaw3-hd"><b>Pair your own PC (Local &amp; Free)</b><span style="font-size:11.5px">' + pcStatus + '</span></div>' +
        '<p style="margin:0;font-size:12.5px;color:var(--muted)">Run one command on your computer to connect your local GPU/CPU node. Once paired, selecting <b>My own PC</b> sends queries directly to your machine instead of Aitherium Cloud.</p>' +
        '<code class="oaw3-code">npx @aitherium/awsh\n# or: adk connect</code>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="oaw3-btn pri" data-3installmodal="1">Install AitherOS / My PC</button><a class="oaw3-btn" href="/mesh">Open Mesh &amp; Pair Device →</a><button type="button" class="oaw3-btn" data-3reprobe="1">Re-check PC</button></div>' +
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
      '<button type="button" class="oaw3-link" data-3launchos="1"><div><b>Launch HomeOS / AitherOS Desktop</b><span>Open the full floating-window OS shell (Home · Dev · Work · FAIRIES)</span></div><span>→</span></button>' +
      '<button type="button" class="oaw3-link" data-3tab="Linux OS"><div><b>Open awnix</b><span>In-browser Linux 7 + awzeal WebGPU/WASM</span></div><span>→</span></button>' +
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
      : state.compute === "browser-linux"
        ? "awnix Linux 7 + awzeal"
        : "Aitherium Cloud";

    return '<div class="oaw3-card">' +
      '<div class="oaw3-hd"><h2>' + esc(state.wsName) + '</h2><span class="oaw3-ws-tag">' + esc(state.wsTag) + '</span></div>' +
      appsHtml +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="oaw3-btn pri" data-3tab="Linux OS">Boot awnix</button>' +
        '<button type="button" class="oaw3-btn" data-3tab="Apps">+ Add an app</button>' +
        '<button type="button" class="oaw3-btn" data-3openspace="1">Open Space →</button>' +
      '</div>' +
    '</div>' +
    '<div class="oaw3-card"><div class="oaw3-hd"><b>' + tasksCardTitle + '</b><span style="font-size:11.5px;color:var(--muted)">' + tasksCardCount + '</span></div>' + tasksHtml + '</div>' +
    '<button type="button" class="oaw3-link" data-3tab="Linux OS"><div><b>Open awnix</b><span>In-browser Linux 7.3.4+ kernel + awzeal WebGPU/WASM</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Workloads"><div><b>Workloads &amp; Routines</b><span>Live GPU slots, 15m consumers &amp; awrise wakes</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="AitherOne"><div><b>AitherOne Suite</b><span>Docs, Sheets, Slides, Tables &amp; full Blog CMS</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Blogs"><div><b>Blog CMS (Dual-Blog Studio)</b><span>Write, upload charts, schedule &amp; publish blog posts</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Studio"><div><b>AitherStudio</b><span>Unified Iris · Media &amp; Design + App Builder</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Files"><div><b>Files &amp; Permissions</b><span>' + sharedCount + ' shared with agents</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="People"><div><b>People &amp; Profile</b><span>LinkedIn import &amp; active agents</span></div><span>→</span></button>' +
    '<button type="button" class="oaw3-link" data-3tab="Build"><div><b>Build &amp; MCP</b><span>Connect editors, CLI, or your own PC</span></div><span>→</span></button>';
  }

  function renderChatMessage(m, idx) {
    if (m.me) return '<div class="oaw3-me" id="oaw3Turn_' + idx + '" data-turn-idx="' + idx + '">' + esc(m.me) + '</div>';
    var h = '<div class="oaw3-bot">';
    if (m.agentBuilder) {
      h += renderAgentBuilderCard(m);
    } else if (m.agentSteps && m.agentSteps.length) {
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
          (m.artifact ? '<button type="button" class="oaw3-msg-act" data-3openartifact="' + esc(m.artifact.id) + '">Open Artifact</button>' : '') +
          '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '" title="Copy">Copy</button>' +
          '<button type="button" class="oaw3-msg-act" data-3fork="' + idx + '" title="Fork Conversation">⑂ Fork</button>' +
          '<button type="button" class="oaw3-msg-act" data-3regen="' + idx + '" title="Regenerate">Regenerate</button>' +
          '<button type="button" class="oaw3-msg-act" data-3toapp="' + idx + '">Build Live App</button>' +
        '</div>';
      }
      h += '</div>';
    } else if (m.linuxRun) {
      var lr = m.linuxRun;
      var exitPill = lr.running
        ? '<span class="oaw3-linux-pill">running...</span>'
        : '<span class="oaw3-linux-pill ' + (lr.exitCode === 0 ? "ok" : "err") + '">exit ' + esc(String(lr.exitCode)) + '</span>';
      var msPill = lr.elapsedMs != null ? '<span class="oaw3-linux-pill">' + esc(String(lr.elapsedMs)) + ' ms</span>' : '';
      var distroPill = lr.distro ? '<span class="oaw3-linux-pill">' + esc(String(lr.distro)) + '</span>' : '';
      var awzealPill = lr.awzealBackend ? '<span class="oaw3-linux-pill">' + esc("awzeal · " + lr.awzealBackend) + '</span>' : '';
      h += '<div class="oaw3-ans oaw3-linux-card">' +
        (m.hood ? renderHoodHtml(m.hood, Boolean(m.streaming)) : '') +
        '<div class="oaw3-linux-hd">' +
          '<span class="oaw3-linux-cmd">$ ' + esc(lr.command || "") + '</span>' +
          '<span class="oaw3-linux-badges">' + exitPill + msPill + distroPill + awzealPill + '<span class="oaw3-linux-pill priv">0 bytes sent to server</span></span>' +
        '</div>' +
        '<pre class="oaw3-code"><div class="oaw3-code-hd"><span>' + esc(lr.uname || "Linux 7.3.4+ aarch64") + '</span><span class="oaw3-code-acts"><button type="button" class="oaw3-code-cp" data-3copycode="1">Copy</button></span></div><code>' + esc(lr.running ? "Waiting for awnix Linux 7 output..." : (lr.stdout || "(no output)")) + '</code></pre>' +
        (m.meta ? '<div class="oaw3-ans-meta">' + esc(m.meta) + '</div>' : '') +
        (!lr.running
          ? '<div class="oaw3-msg-acts">' +
              '<button type="button" class="oaw3-msg-act" data-3tab="Linux OS">Open awnix</button>' +
              '<button type="button" class="oaw3-msg-act" data-3rerunlinux="' + idx + '">Re-run</button>' +
              '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '">Copy</button>' +
            '</div>'
          : '') +
      '</div>';
    } else if (m.wfpApp) {
      var wa = m.wfpApp;
      var previewUrl = wa.url + (wa.url.indexOf("?") === -1 ? "?t=" : "&t=") + (wa._ts || Date.now());
      h += '<div class="oaw3-suite-card" style="gap:10px">' +
        (m.hood ? renderHoodHtml(m.hood, false) : '') +
        '<div class="oaw3-hd"><b>Live App · ' + esc(wa.title || wa.script_name) + '</b>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button type="button" class="oaw3-btn pri" style="padding:3px 9px;font-size:11.5px" data-3openwfpos="' + esc(wa.url) + '" data-3wfptitle="' + esc(wa.title || wa.script_name) + '">Deploy to OS</button>' +
            '<a class="oaw3-btn" style="padding:3px 9px;font-size:11.5px;text-decoration:none" href="' + esc(wa.url) + '" target="_blank" rel="noopener noreferrer">Open ↗</a>' +
            '<button type="button" class="oaw3-btn" style="padding:3px 9px;font-size:11.5px" data-3copyurl="' + esc(wa.url) + '">Copy Share Link</button>' +
            '<button type="button" class="oaw3-btn" style="padding:3px 9px;font-size:11.5px" data-3newapp="1">New App</button>' +
          '</div></div>' +
        '<iframe src="' + esc(previewUrl) + '" sandbox="allow-scripts allow-forms" credentialless style="width:100%;height:460px;border:1px solid var(--line);border-radius:10px;background:#07080B" title="' + esc(wa.title || "Live App") + '"></iframe>' +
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
          (m.artifact ? '<button type="button" class="oaw3-msg-act" data-3openartifact="' + esc(m.artifact.id) + '">Open Artifact</button>' : '') +
          '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '" title="Copy">Copy</button>' +
          '<button type="button" class="oaw3-msg-act" data-3fork="' + idx + '" title="Fork Conversation">⑂ Fork</button>' +
          '<button type="button" class="oaw3-msg-act" data-3regen="' + idx + '" title="Regenerate">Regenerate</button>' +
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
        var srcDoms = [];
        for (var dIdx = 0; dIdx < m.sources.length && srcDoms.length < 3; dIdx++) {
          var dm = formatDomain(m.sources[dIdx].url || m.sources[dIdx].href || "");
          if (dm && srcDoms.indexOf(dm) === -1) srcDoms.push(dm);
        }
        var domSummary = srcDoms.length ? srcDoms.join(" · ") + (m.sources.length > srcDoms.length ? " +" + (m.sources.length - srcDoms.length) : "") : "";
        h += '<details class="oaw3-srcs" data-3srcs-idx="' + idx + '"' + (m._sourcesOpen ? ' open' : '') + '>' +
          '<summary class="oaw3-srcs-pill" data-3togglesrcs="' + idx + '">' +
            '<span class="oaw3-srcs-ic" aria-hidden="true">◈</span>' +
            '<span class="oaw3-srcs-lbl">Sources (' + m.sources.length + ')</span>' +
            (domSummary ? '<span class="oaw3-srcs-doms">' + esc(domSummary) + '</span>' : '') +
            '<span class="oaw3-srcs-chev" aria-hidden="true">▸</span>' +
          '</summary>' +
          '<div class="oaw3-srcs-list">' + m.sources.map(function (s, sIdx) {
            var u = s.url || s.href || "#";
            var title = cleanSnippetTextUi(s.title || s.name || u);
            var dom = formatDomain(u);
            var snip = cleanSnippetTextUi(s.snippet || s.description || "");
            var pBadge = providerBadgeHtml(s.provider);
            return '<a class="oaw3-src" data-3src-num="' + (sIdx + 1) + '" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"><b>' + pBadge + (sIdx + 1) + '. ' + esc(title) + '</b><span>' + esc(dom ? (dom + (snip ? " — " + snip : "")) : (snip || u)) + '</span></a>';
          }).join("") + '</div></details>';
      }
      if (m.meta) h += '<div class="oaw3-ans-meta">' + esc(m.meta) + '</div>';
      if (!m.streaming && m.text && !m.sign && !m.pairPc) {
        h += '<div class="oaw3-msg-acts">' +
          '<button type="button" class="oaw3-msg-act oaw3-msg-act-home" data-3savetohome="' + idx + '" title="Save answer and sources to a Home as a Page or Task">🏡 Save to Home</button>' +
          (m.artifact ? '<button type="button" class="oaw3-msg-act" data-3openartifact="' + esc(m.artifact.id) + '">Open Artifact</button>' : '') +
          '<button type="button" class="oaw3-msg-act" data-3copymsg="' + idx + '" title="Copy">Copy</button>' +
          '<button type="button" class="oaw3-msg-act" data-3fork="' + idx + '" title="Fork Conversation">⑂ Fork</button>' +
          '<button type="button" class="oaw3-msg-act" data-3regen="' + idx + '" title="Regenerate">Regenerate</button>' +
          '<button type="button" class="oaw3-msg-act" data-3toapp="' + idx + '">Build Live App</button>' +
        '</div>';
      }
      h += '</div>';
    }
    if (m.pairPc) {
      h += '<div class="oaw3-act oaw3-act-warn"><div class="oaw3-act-body"><b>Connect your PC first</b><span>' +
        esc(m.errText || "You selected My own PC, so nothing was sent to Aitherium Cloud. Pair your local PC to run on your own hardware, or switch to Aitherium Cloud.") +
        '</span></div><div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="oaw3-btn pri" data-3tab="Build">Pair your PC</button>' +
        '<button type="button" class="oaw3-btn" data-3usecloud="' + idx + '">Use Aitherium Cloud</button>' +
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

  function bindFlowScrollGuard(fl) {
    if (!fl || fl._oaw3ScrollGuardBound) return;
    fl._oaw3ScrollGuardBound = true;
    fl.addEventListener("scroll", function () {
      if (fl._oaw3ProgrammaticScroll) {
        fl._oaw3ProgrammaticScroll = false;
        return;
      }
      var distFromBottom = fl.scrollHeight - fl.scrollTop - fl.clientHeight;
      fl._oaw3UserScrolledUp = distFromBottom > 48;
    }, { passive: true });
  }

  function followStreamingAnswer(fl) {
    if (!fl || fl._oaw3UserScrolledUp) return;
    var activeBody = fl.querySelector(".oaw3-streaming-body");
    var card = activeBody ? activeBody.closest(".oaw3-bot") : null;
    if (!card) return;
    var cardTop = Math.max(0, card.offsetTop - 16);
    var bodyBottom = activeBody.offsetTop + activeBody.offsetHeight + 28;
    if (bodyBottom <= fl.scrollTop + fl.clientHeight) return;
    var desired = Math.max(0, bodyBottom - fl.clientHeight);
    var clamped = Math.min(desired, cardTop);
    if (clamped > fl.scrollTop) {
      fl._oaw3ProgrammaticScroll = true;
      fl.scrollTop = clamped;
    }
  }

  function syncFlowViewportAfterDraw(fl) {
    if (!fl) return;
    bindFlowScrollGuard(fl);
    var prevScrollTop = fl.scrollTop;
    var userCount = 0;
    for (var ci = 0; ci < state.chat.length; ci++) {
      if (state.chat[ci] && state.chat[ci].me) userCount++;
    }
    var prevUserCount = typeof fl._oaw3SeenUserCount === "number" ? fl._oaw3SeenUserCount : 0;
    var prevThreadId = fl._oaw3SeenThreadId || "";
    var curThreadId = state.activeThreadId || "";
    var isNewUserTurn = userCount > prevUserCount;
    var isThreadSwitch = curThreadId !== prevThreadId && state.chat.length > 0;
    fl._oaw3SeenUserCount = userCount;
    fl._oaw3SeenThreadId = curThreadId;

    if (!state.chat.length) {
      fl._oaw3UserScrolledUp = false;
      return;
    }
    if (isNewUserTurn) {
      fl._oaw3UserScrolledUp = false;
      var meBubbles = fl.querySelectorAll(".oaw3-me");
      var lastMe = meBubbles.length ? meBubbles[meBubbles.length - 1] : null;
      fl._oaw3ProgrammaticScroll = true;
      fl.scrollTop = lastMe ? Math.max(0, lastMe.offsetTop - 12) : fl.scrollHeight;
    } else if (isThreadSwitch) {
      fl._oaw3UserScrolledUp = false;
      var allBots = fl.querySelectorAll(".oaw3-bot");
      var lastBot = allBots.length ? allBots[allBots.length - 1] : null;
      fl._oaw3ProgrammaticScroll = true;
      fl.scrollTop = lastBot ? Math.max(0, lastBot.offsetTop - 16) : fl.scrollHeight;
    } else {
      // Same turn (e.g., sources arrived, streaming finished, or toggle clicked):
      // preserve exact reading scroll position instead of yanking past the text.
      fl._oaw3ProgrammaticScroll = true;
      fl.scrollTop = prevScrollTop;
    }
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
    var optPop = document.getElementById("oaw3OptPop");
    var optBtn = document.querySelector("[data-3opts]");
    if (optPop) optPop.hidden = !state.optionsOpen;
    if (optBtn) {
      optBtn.setAttribute("aria-expanded", state.optionsOpen ? "true" : "false");
      optBtn.classList.toggle("on", Boolean(state.optionsOpen));
    }
    var addPop = document.getElementById("oaw3AddPop");
    var addBtn = document.querySelector("[data-3addmenu]");
    if (addPop) addPop.hidden = !state.addMenuOpen;
    if (addBtn) {
      addBtn.setAttribute("aria-expanded", state.addMenuOpen ? "true" : "false");
      addBtn.classList.toggle("on", Boolean(state.addMenuOpen));
    }
    var modePop = document.getElementById("oaw3ModePop");
    var modeBtn = document.querySelector("[data-3modemenu]");
    if (modePop) modePop.hidden = !state.modeMenuOpen;
    if (modeBtn) {
      modeBtn.setAttribute("aria-expanded", state.modeMenuOpen ? "true" : "false");
      modeBtn.classList.toggle("on", Boolean(state.modeMenuOpen));
    }
    var hostPop = document.getElementById("oaw3HostPop");
    var hostBtn = document.querySelector("[data-3hostmenu]");
    if (hostPop) hostPop.hidden = !state.hostMenuOpen;
    if (hostBtn) {
      hostBtn.setAttribute("aria-expanded", state.hostMenuOpen ? "true" : "false");
      hostBtn.classList.toggle("on", Boolean(state.hostMenuOpen));
    }
    var wsPop = document.getElementById("oaw3WsPop");
    var wsBtn = document.querySelector("[data-3wsmenu]");
    if (wsPop) wsPop.hidden = !state.wsMenuOpen;
    if (wsBtn) {
      wsBtn.setAttribute("aria-expanded", state.wsMenuOpen ? "true" : "false");
      wsBtn.classList.toggle("on", Boolean(state.wsMenuOpen));
    }
    var wsActPop = document.getElementById("oaw3WsActPop");
    var wsActBtn = document.querySelector("[data-3wsactmenu]");
    if (wsActPop) wsActPop.hidden = !state.wsActMenuOpen;
    if (wsActBtn) {
      wsActBtn.setAttribute("aria-expanded", state.wsActMenuOpen ? "true" : "false");
      wsActBtn.classList.toggle("on", Boolean(state.wsActMenuOpen));
    }
  }

  function ensureGlobalDock() {
    ensureStyles();
    var dock = document.getElementById("oaw3GlobalDock");
    if (dock && document.getElementById("oaw3LinuxFrame")) return dock;
    var appEl = document.querySelector(".app") || document.body;
    if (!dock) {
      dock = document.createElement("aside");
      dock.id = "oaw3GlobalDock";
      dock.className = "oaw3-right oaw3-gdock";
      dock.setAttribute("aria-label", "Workspace side panel");
      dock.innerHTML =
        '<div class="oaw3-resizer" id="oaw3Resizer" title="Drag to resize panel"></div>' +
        '<div class="oaw3-tabs" id="oaw3TabsBar">' +
          '<div class="oaw3-tl-wrap" id="oaw3TlWrap"><div class="oaw3-tl" id="oaw3Tl" role="tablist" aria-label="Side panel tabs"></div></div>' +
          '<button type="button" class="oaw3-tl-more" id="oaw3TlMore" data-3scrolltabs="1" hidden aria-label="Scroll more tabs">›</button>' +
          '<div class="oaw3-menu">' +
            '<button type="button" class="oaw3-ib" data-3menu="1" aria-label="Open workspace tab" title="Open Workspace Tabs">+</button>' +
            '<div class="oaw3-pop" id="oaw3MenuPop" hidden>' +
              '<div class="oaw3-pop-sec">Core Workspace</div>' +
              '<button type="button" data-act="newproject">+ New World / Space / Project</button>' +
              '<button type="button" data-act="opentabconfig">⚙ Customize Workspace Tabs</button>' +
              '<button type="button" data-act="projinvite">✉ Invite People</button>' +
              '<button type="button" data-3tab="Mailbox">Mailbox (Decisions &amp; Mail)</button>' +
              '<button type="button" data-3connectmodal="1">+ Connect Agents &amp; MCP</button>' +
              '<button type="button" data-3tab="ws:__tasks__">Tasks</button>' +
              '<button type="button" data-3tab="ws:__docs__">Docs &amp; Wiki</button>' +
              '<button type="button" data-3tab="ws:__dev__">Repos &amp; PRs</button>' +
              '<button type="button" data-3tab="ws:__room__">Company Room</button>' +
              '<button type="button" data-3tab="Files">Files &amp; Strata</button>' +
              '<button type="button" data-3tab="ws:__mesh__">Tunnels &amp; Previews</button>' +
              '<button type="button" data-3tab="Artifact">Live Artifacts</button>' +
              '<button type="button" data-3tab="Linux OS">&gt;_ awnix</button>' +
              '<div class="oaw3-pop-sec">Developer Docs &amp; API</div>' +
              '<button type="button" data-3tab="DevDocs">&lt;/&gt; Dev Docs Quick Reference</button>' +
              '<a style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-radius:7px;font-size:12.5px;font-weight:550;color:var(--ink,#E4E8F0);text-decoration:none" href="/developers"><span>⌘ Developers &amp; API 3.1</span><span style="opacity:.65">↗</span></a>' +
              '<a style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-radius:7px;font-size:12.5px;font-weight:550;color:var(--ink,#E4E8F0);text-decoration:none" href="/docs/agents"><span>✦ Agent Docs &amp; Schema</span><span style="opacity:.65">↗</span></a>' +
              '<a style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-radius:7px;font-size:12.5px;font-weight:550;color:var(--ink,#E4E8F0);text-decoration:none" href="/start"><span>↗ 5-Track Quickstart</span><span style="opacity:.65">↗</span></a>' +
              '<div class="oaw3-pop-sec">OccupySaaS Hydra &amp; Ops</div>' +
              '<button type="button" data-3tab="ws:__hydra_ops__">Ops Autopilot / Morning Brief</button>' +
              '<button type="button" data-3tab="ws:__servidora__">Servidora ITSM</button>' +
              '<button type="button" data-3tab="ws:__sophidora__">Sophidora Wiki</button>' +
              '<button type="button" data-3tab="ws:__whisperwell__">Whisperwell Chat</button>' +
              '<button type="button" data-3tab="ws:__serenehr__">SereneHR</button>' +
              '<button type="button" data-3tab="ws:__greetwell__">Greetwell Support</button>' +
              '<button type="button" data-3tab="ws:__datawell__">Datawell Lakehouse</button>' +
              '<button type="button" data-3tab="ws:__uprize_roles__">UprizeOS Sovereign Roles</button>' +
              '<button type="button" data-3tab="ws:__crm__">SalesCompel CRM</button>' +
              '<button type="button" data-3tab="ws:__gidora__">Gidora Issues</button>' +
              '<div class="oaw3-pop-sec">Suite &amp; App Catalog</div>' +
              '<button type="button" data-3tab="AitherOne">AitherOne + Blog CMS</button>' +
              '<button type="button" data-3tab="ws:mail">AitherMail</button>' +
              '<button type="button" data-3tab="Studio">AitherStudio</button>' +
              '<button type="button" data-3tab="ws:__agents__">Agents &amp; MCP</button>' +
              '<button type="button" data-3tab="ws:__swarms__">Swarms &amp; Compute</button>' +
              '<button type="button" data-3tab="Apps">App Catalog (Projects · Apps · Solutions)</button>' +
              '<button type="button" data-3tab="OpenAWFeed">openAW (Social / Feed)</button>' +
              '<button type="button" data-3tab="Workspace">AitherOS</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="oaw3-btn oaw3-conn-trigger oaw3-hide-mob" id="oaw3DockConnectBtn" data-3connectmodal="1" title="Connect Aither Stack, Coding Agents, Remote MCP, or A2A/ACP">+ Connect</button>' +
          '<button type="button" class="oaw3-ib oaw3-hide-mob" id="oaw3WideBtn" data-3wide="1" title="Expand full width" aria-label="Expand panel">⤢</button>' +
          '<button type="button" class="oaw3-ib" data-3hide="1" title="Hide side panel" aria-label="Hide side panel">◧</button>' +
        '</div>' +
        '<div class="oaw3-pane" id="oaw3PaneHost">' +
          '<div class="oaw3-ws-host" id="oaw3WsHost"></div>' +
          '<div class="oaw3-msgr-host" id="oaw3MsgrHost"></div>' +
          '<div class="oaw3-workloads-host" id="oaw3WorkloadsHost" style="display:none;flex:1;min-height:0;overflow:auto"></div>' +
          '<div class="oaw3-panel-host" id="oaw3PanelHost" style="display:none;flex:1;min-height:0;overflow:auto;padding:12px"></div>' +
          '<div class="oaw3-tab-content" id="oaw3TabContent" style="display:none"></div>' +
        '</div>' +
        '<div class="oaw3-persist" id="oaw3PersistBar" hidden>' +
          '<div class="oaw3-persist-txt"><b>Ephemeral browser session</b> · Sign in to save your workspace, artifacts &amp; files across sessions, or connect your own PC.</div>' +
          '<div class="oaw3-persist-acts">' +
            '<button type="button" class="oaw3-btn pri" data-act="signin">Sign in to save</button>' +
            '<button type="button" class="oaw3-btn" data-3installmodal="1">Connect my PC</button>' +
          '</div>' +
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
      rb.setAttribute("aria-label", "Open Workspace side panel");
      rb.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:var(--accent);display:inline-block"></span><span>Workspace</span>';
      document.body.appendChild(rb);
      rb.addEventListener("click", function () {
        state.rightOpen = true;
        drawDock();
        syncGlobalAskBounds();
      });
    }

    var paneHost = dock.querySelector("#oaw3PaneHost");
    if (paneHost && !document.getElementById("oaw3LinuxFrame")) {
      var lfr = document.createElement("iframe");
      lfr.id = "oaw3LinuxFrame";
      lfr.className = "oaw3-frame";
      lfr.title = "awnix Linux 7 + awzeal";
      lfr.allow = "cross-origin-isolated; clipboard-read; clipboard-write";
      lfr.style.display = "none";
      state.linuxSrc = "";
      lfr.addEventListener("load", function () {
        if (!state.linuxSrc || !lfr.contentWindow) return;
        try { lfr.contentWindow.postMessage({ type: "openaw:linux-ping" }, window.location.origin); } catch (_) {}
      });
      paneHost.appendChild(lfr);
    }

    var tl = dock.querySelector("#oaw3Tl");
    if (tl && !tl._oaw3ScrollBound) {
      tl._oaw3ScrollBound = true;
      tl.addEventListener("scroll", syncTabOverflowCue, { passive: true });
    }
    bindGlobalHandlers(dock);
    return dock;
  }

  function syncComposerHeight(ta) {
    if (!ta) return;
    var minH = 52;
    var maxH = 240;
    ta.style.height = "auto";
    var sh = ta.scrollHeight || minH;
    ta.style.height = Math.min(maxH, Math.max(minH, sh)) + "px";
    ta.style.overflowY = "auto";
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
            '<div class="oaw3-tl-rail" id="oaw3TlRail" aria-label="Conversation turn timeline" hidden></div>' +
            '<div class="oaw3-flow" id="oaw3Flow"></div>' +
            '<div class="oaw3-ask" id="oaw3AskHost">' +
              '<div class="oaw3-home-starters" id="oaw3HomeStarters" hidden></div>' +
              '<div class="oaw3-att-bar" id="oaw3AttBar" hidden></div>' +
              '<div class="oaw3-capsule" id="oaw3Capsule">' +
                '<div class="oaw3-slash-pop" id="oaw3SlashPop" role="listbox" aria-label="Slash commands" hidden></div>' +
                '<div class="oaw3-mention-pop" id="oaw3MentionPop" role="listbox" aria-label="Mention members and agents" hidden></div>' +
                '<div class="oaw3-cap-top" id="oaw3CapTop"></div>' +
                '<form class="oaw3-box" id="oaw3Form" autocomplete="off">' +
                  '<input id="oaw3FileIn" type="file" multiple hidden>' +
                  '<textarea id="oaw3Q" rows="2" aria-label="Ask anything, @ to mention, / for actions" placeholder="Ask anything, @ to mention, / for actions"></textarea>' +
                  '<div class="oaw3-box-bar" id="oaw3BoxBar"></div>' +
                '</form>' +
              '</div>' +
              '<div class="oaw3-foot" id="oaw3FootHost" hidden></div>' +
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
    if (!state.userPickedTab || state.activeTab === "awcopilot") {
      state.activeTab = "Workspace";
    }
    if (state.tabs.indexOf("Workspace") === -1) state.tabs.unshift("Workspace");
    persistTabsState();
    var dock = ensureGlobalDock();
    if (!dock) return;

    try {
      document.documentElement.style.setProperty("--oaw3-rw", state.rightWidth + "px");
      document.body.classList.add("oaw3-dock-on");
      document.body.classList.toggle("oaw3-dock-closed", !state.rightOpen);
      document.body.classList.toggle("oaw3-dock-wide", Boolean(state.wide && state.rightOpen));
      document.body.classList.toggle("oaw3-dock-hidden", isEmbed || signinOpen);
      document.body.classList.remove("oaw3-copilot-visible");
    } catch (_) {}

    var isLinuxTab = state.activeTab === "Linux OS";
    var isWorkspaceTab = state.activeTab === "Workspace";
    var isMessengerTab = state.activeTab === "Messenger";
    var isWorkloadsTab = state.activeTab === "Workloads";
    var isFrameTab = state.activeTab === "Studio" || state.activeTab === "Desktop" || state.activeTab === "AitherOne" || state.activeTab === "Blogs" || state.activeTab === "Artifact" || state.activeTab === "OpenAWFeed";
    var desiredLinuxSrc = getDesiredLinuxSrc();

    var persistBar = dock.querySelector("#oaw3PersistBar");
    if (persistBar) {
      var showPersist = !(ctx && ctx.signedIn) && Boolean(state.hasEphemeralWork || state.activeArtifact || state.activeWfpApp || state.linuxSrc);
      persistBar.hidden = !showPersist;
    }

    var PANEL_LABELS = {
      "ws:__tasks__": "Tasks",
      "ws:__docs__": "Docs & Wiki",
      "ws:__dev__": "Repos & PRs",
      "ws:__room__": "Company Room",
      "ws:__mesh__": "Tunnels & Previews",
      "ws:__hydra_ops__": "Ops Autopilot",
      "ws:__servidora__": "Servidora ITSM",
      "ws:__sophidora__": "Sophidora Wiki",
      "ws:__whisperwell__": "Whisperwell Chat",
      "ws:__serenehr__": "SereneHR",
      "ws:__greetwell__": "Greetwell Support",
      "ws:__datawell__": "Datawell Lakehouse",
      "ws:__uprize_roles__": "UprizeOS Roles",
      "ws:__crm__": "SalesCompel CRM",
      "ws:__gidora__": "Gidora Issues",
      "ws:mail": "AitherMail",
      "ws:__agents__": "Agents & MCP",
      "ws:__swarms__": "Swarms & Compute",
      "Apps": "App Catalog",
      "Artifact": "Live Artifacts",
      "Linux OS": ">_ awnix",
      "Files": "Files & Strata",
      "AitherOne": "AitherOne Docs",
      "OpenAWFeed": "openAW (Social / Feed)",
      "Studio": "AitherStudio",
      "Mailbox": "Mailbox",
      "DevDocs": "Dev Docs"
    };
    var tabsHtml = state.tabs.filter(function (t) { return t !== "awcopilot" && t !== "Messenger"; }).map(function (t) {
      var label = PANEL_LABELS[t] || (t.indexOf("app:") === 0 ? t.slice(4) : t);
      var on = t === state.activeTab;
      var pinned = t === "Workspace";
      var linuxDotColor = state.linuxStatus === "ready" ? "#38BDF8" : state.linuxStatus === "booting" ? "#F59E0B" : state.linuxStatus === "error" ? "#F87171" : "#94A3B8";
      var tabTitleAttr = t === "Linux OS" ? ' title="In-browser awnix Linux 7 + awzeal WebGPU/WASM"' : '';
      var dot = t === "Linux OS"
        ? '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + linuxDotColor + ';margin-right:5px;vertical-align:middle"></span>'
        : '';
      return '<div class="oaw3-tab' + (on ? " on" : "") + '" role="presentation">' +
        '<button type="button" role="tab" aria-selected="' + (on ? "true" : "false") + '" data-3tab="' + esc(t) + '"' + tabTitleAttr + (on ? ' aria-current="true"' : '') + '>' + dot + esc(label) + '</button>' +
        (pinned ? '' : '<button type="button" class="oaw3-x" tabindex="-1" data-3close="' + esc(t) + '" aria-label="Close ' + esc(label) + '">✕</button>') +
      '</div>';
    }).join("");

    var tl = dock.querySelector("#oaw3Tl");
    if (tl) {
      if (tabsHtml !== tl._lastTabsHtml) {
        tl._lastTabsHtml = tabsHtml;
        tl.innerHTML = tabsHtml;
      }
      if (tl._lastActiveTab !== state.activeTab) {
        tl._lastActiveTab = state.activeTab;
        requestAnimationFrame(function () {
          syncTabOverflowCue();
          var activeBtn = tl.querySelector('.oaw3-tab.on');
          if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
            try { activeBtn.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" }); } catch (_) {}
          }
        });
      } else {
        requestAnimationFrame(syncTabOverflowCue);
      }
    }
    var wideBtn = dock.querySelector("#oaw3WideBtn");
    if (wideBtn) {
      wideBtn.textContent = state.wide ? "⤡" : "⤢";
      wideBtn.title = state.wide ? "Split view" : "Expand full width";
    }
    var msgrBar = dock.querySelector("#oaw3MsgrBar");
    var msgrBarState = dock.querySelector("#oaw3MsgrBarState");
    if (msgrBar) msgrBar.classList.toggle("on", isMessengerTab);
    if (msgrBarState) msgrBarState.textContent = isMessengerTab ? "Close v" : "Open ^";
    syncMenusOnly();

    var existingLinuxFrame = document.getElementById("oaw3LinuxFrame");
    var wsHost = dock.querySelector("#oaw3WsHost");
    var msgrHost = dock.querySelector("#oaw3MsgrHost");
    var wlHost = dock.querySelector("#oaw3WorkloadsHost");
    var panelHost = dock.querySelector("#oaw3PanelHost");
    var tabContent = dock.querySelector("#oaw3TabContent");
    if (existingLinuxFrame) {
      if (isLinuxTab && !state.linuxSrc) {
        state.linuxStatus = "booting";
        state.linuxSrc = desiredLinuxSrc;
        state.linuxWorkspaceSynced = state.slug || "openaw";
        existingLinuxFrame.src = desiredLinuxSrc;
      }
      existingLinuxFrame.style.display = isLinuxTab ? "block" : "none";
      if (state.linuxSrc && state.linuxStatus === "ready") {
        syncWorkspaceToLinuxFrame();
      }
    }
    var wsMountedOk = false;
    if (wsHost) {
      var isEntityPath = /^\/([whsp])\/[^/]+/i.test(String((window.location && window.location.pathname) || ""));
      var shouldMountWsOs = isWorkspaceTab && Boolean(state.rightOpen) && (Boolean(ctx.signedIn) || Boolean(state.forceWsOs) || Boolean(deepLinkOsTier) || isEntityPath) && typeof ctx.mountWorkstation === "function";
      if (shouldMountWsOs) {
        wsHost.style.display = "flex";
        var wsKey = state.slug + ":" + (ctx.signedIn ? "in" : "out");
        if (state.mountedWsSlug !== wsKey || !wsHost.childElementCount) {
          if (state.wsHandle && typeof state.wsHandle.destroy === "function") {
            try { state.wsHandle.destroy(); } catch (_) {}
          }
          state.wsHandle = null;
          wsHost.innerHTML = "";
          try {
            var hdl = ctx.mountWorkstation(wsHost, state.slug, state.wsName, state.pendingWsWindow || "aitheros");
            if (hdl) {
              state.wsHandle = typeof hdl === "object" ? hdl : null;
              state.mountedWsSlug = wsKey;
              state.pendingWsWindow = "";
              wsMountedOk = true;
            }
          } catch (_) {}
        } else {
          wsMountedOk = true;
          if (state.pendingWsWindow && state.wsHandle && typeof state.wsHandle.openWindow === "function") {
            var pw = state.pendingWsWindow;
            state.pendingWsWindow = "";
            try { state.wsHandle.openWindow(pw); } catch (_) {}
          }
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
    var wlMountedOk = false;
    if (wlHost) {
      if (isWorkloadsTab) {
        wlHost.style.display = "block";
        var wlKey = state.slug + ":" + (ctx.signedIn ? "in" : "out");
        if (state.mountedWlKey !== wlKey || !wlHost.childElementCount) {
          wlHost.textContent = "";
          if (window.OpenAWWorkloadsPanel && typeof window.OpenAWWorkloadsPanel.mount === "function") {
            try {
              window.OpenAWWorkloadsPanel.mount(wlHost, {
                compact: true,
                signedIn: Boolean(ctx.signedIn),
                onSignIn: ctx.onSignUp,
              });
              state.mountedWlKey = wlKey;
              wlMountedOk = true;
            } catch (_) {}
          } else if (typeof window.OpenAWLazyLoad === "function") {
            wlHost.textContent = "Loading Workloads & Routines…";
            wlMountedOk = true;
            window.OpenAWLazyLoad("workloads", function () {
              state.mountedWlKey = "";
              drawDock();
            });
          }
        } else {
          wlMountedOk = true;
        }
        if (!wlMountedOk) wlHost.style.display = "none";
      } else {
        wlHost.style.display = "none";
      }
    }
    var panelMountedOk = false;
    var isDynamicPanel = (String(state.activeTab || "").indexOf("ws:") === 0 || state.activeTab === "Apps");
    if (panelHost) {
      if (isDynamicPanel && typeof ctx.mountWorkspacePanel === "function") {
        var panelKey = state.slug + ":" + state.activeTab + ":" + (ctx.signedIn ? "in" : "out");
        if (state.mountedPanelKey !== panelKey || !panelHost.childElementCount) {
          state.mountedPanelKey = panelKey;
          panelHost._oawPanelSeq = (panelHost._oawPanelSeq || 0) + 1;
          panelHost.dataset.panelKey = panelKey;
          try {
            panelMountedOk = Boolean(ctx.mountWorkspacePanel(panelHost, state.activeTab, state.slug));
          } catch (_) { panelMountedOk = false; }
          if (!panelMountedOk && state.mountedPanelKey === panelKey) {
            state.mountedPanelKey = "";
          }
        } else {
          panelMountedOk = true;
        }
        panelHost.style.display = panelMountedOk ? "block" : "none";
      } else {
        panelHost.style.display = "none";
      }
    }
    if (tabContent) {
      tabContent.className = "oaw3-tab-content" + (isFrameTab ? " is-frame" : "");
      if (isLinuxTab || (isWorkspaceTab && wsMountedOk) || (isMessengerTab && msgrMountedOk) || (isWorkloadsTab && wlMountedOk) || panelMountedOk) {
        tabContent.style.display = "none";
      } else {
        tabContent.innerHTML = renderRightPane();
        tabContent.style.display = "flex";
        if (state.activeTab === "Artifact") {
          setTimeout(syncArtifactSandboxFrame, 60);
        }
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
    var quotaPending = !ctx.signedIn && !state.serverQuotaLoaded;
    var rem = ctx.signedIn
      ? null
      : (state.serverQuotaLoaded && typeof state.serverQuotaRemaining === "number"
        ? Math.max(0, state.serverQuotaRemaining)
        : null);
    try { document.body.classList.add("oaw3-active"); } catch (_) {}

    var root = ensureShell();
    if (!root) return;

    var guestLineHtml = ctx.signedIn
      ? ' Free beta · 5 searches &amp; 1 Deep Research/day · '
      : (quotaPending
        ? ' Free tier · 5 searches &amp; 1 Deep Research/day · '
        : (rem === 0
          ? ' <button type="button" class="oaw3-cta-link" data-3signup="1">Create a free account to keep asking</button> · '
          : (' ' + rem + ' free ' + (rem === 1 ? 'question' : 'questions') + ' without signing up (5 searches &amp; 1 Deep Research/day) · ')));

    var footRemHtml = ctx.signedIn
      ? ''
      : (quotaPending
        ? '<span class="oaw3-hide-mob">Free tier</span>'
        : (rem === 0
          ? '<button type="button" class="oaw3-cta-link oaw3-hide-mob" data-3signup="1">Create a free account to keep asking</button>'
          : '<span class="oaw3-hide-mob">' + rem + ' free left</span>'));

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
    var greetingName = (ctx.signedIn && ctx.login)
      ? ("Hey " + esc(ctx.login) + ", what would you like to know?")
      : "Ask anything — get sourced answers.";
    var flowHtml = !isEmpty
      ? '<div class="oaw3-col">' + state.chat.map(renderChatMessage).join("") + loadingHtml + '</div>'
      : '<div class="oaw3-home-stage">' +
          '<img class="oaw3-home-emblem" src="/logos/openaw.svg" alt="" aria-hidden="true">' +
          '<h1>' + greetingName + '</h1>' +
          '<p class="oaw3-home-sub">Fast web answers with clickable sources, plus private Homes for family, teams, and projects.</p>' +
        '</div>';

    var startersEl = root.querySelector("#oaw3HomeStarters");
    if (startersEl) {
      startersEl.hidden = !isEmpty;
      if (isEmpty) {
        startersEl.innerHTML =
          '<button type="button" class="oaw3-starter-row" data-3ask="When is the federal tax filing deadline this year and how do extensions work?">' +
            '<span class="oaw3-starter-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>' +
            '<span>When is the federal tax filing deadline this year and how do extensions work?</span>' +
          '</button>' +
          '<button type="button" class="oaw3-starter-row" data-3ask="Compare heat pump vs. gas furnace costs and rebates for a home">' +
            '<span class="oaw3-starter-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7l-2 6h4l-2-6z"/><path d="M19 7l-2 6h4l-2-6z"/></svg></span>' +
            '<span>Compare heat pump vs. gas furnace costs and rebates for a home</span>' +
          '</button>' +
          '<button type="button" class="oaw3-starter-row" data-3ask="Summarize the latest research on sleep quality and caffeine timing with sources">' +
            '<span class="oaw3-starter-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></span>' +
            '<span>Summarize the latest research on sleep quality and caffeine timing with sources</span>' +
          '</button>';
      }
    }

    var tlRail = root.querySelector("#oaw3TlRail");
    if (tlRail) {
      var turns = [];
      for (var ti = 0; ti < state.chat.length; ti++) {
        if (state.chat[ti] && state.chat[ti].me) {
          if (!state.chat[ti].ts) {
            try { state.chat[ti].ts = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch (_) { state.chat[ti].ts = "#" + (turns.length + 1); }
          }
          turns.push({ idx: ti, text: String(state.chat[ti].me), ts: state.chat[ti].ts });
        }
      }
      tlRail.hidden = turns.length === 0;
      if (turns.length) {
        var dotsHtml = turns.map(function (tr, k) {
          var isLast = k === turns.length - 1;
          return '<button type="button" class="oaw3-tl-dot' + (isLast ? ' on' : '') + '" data-3jumpturn="' + tr.idx + '" title="' + esc(tr.text.slice(0, 64)) + '" aria-label="Jump to turn ' + (k + 1) + '"></button>';
        }).join("");
        var rowsHtml = turns.map(function (tr, k) {
          return '<button type="button" class="oaw3-tl-row" data-3jumpturn="' + tr.idx + '">' +
            '<span class="oaw3-tl-time">' + esc(tr.ts || ("#" + (k + 1))) + '</span>' +
            '<span class="oaw3-tl-txt">' + esc(tr.text.slice(0, 60)) + '</span>' +
          '</button>';
        }).join("");
        tlRail.innerHTML = dotsHtml +
          '<div class="oaw3-tl-card">' +
            '<div class="oaw3-tl-hd"><b>Active Conversation</b><span>' + turns.length + (turns.length === 1 ? ' turn' : ' turns') + '</span></div>' +
            rowsHtml +
          '</div>';
      }
    }

    var capTop = root.querySelector("#oaw3CapTop");
    if (capTop) {
      var hostLbl = state.compute === "local"
        ? (state.localNode && state.localNode.online ? state.localNode.name : "My PC")
        : (state.compute === "browser-linux" ? "awnix (In-Browser)" : "Aitherium Cloud");
      var wsList = Array.isArray(ctx.workspaces) ? ctx.workspaces : [];
      var wsQ = String(state.wsFilterQ || "").trim().toLowerCase();
      var wsShown = wsQ
        ? wsList.filter(function (w) { return ((w.name || "") + " " + (w.slug || "")).toLowerCase().indexOf(wsQ) !== -1; }).slice(0, 20)
        : wsList.slice(0, 20);
      var curWsLbl = state.wsScoped === false ? "No Workspace" : (state.wsName || state.slug || "openAW");
      var CAP_IC = {
        pc: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
        cloud: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg>',
        term: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
        folder: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
        grid: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
        agent: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/><line x1="10.4" y1="7.5" x2="6.6" y2="16.5"/><line x1="13.6" y1="7.5" x2="17.4" y2="16.5"/></svg>',
        plus: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
        none: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><line x1="5" y1="5" x2="19" y2="19"/></svg>'
      };
      var hostPop =
        '<div class="oaw3-cap-pop" id="oaw3HostPop"' + (state.hostMenuOpen ? '' : ' hidden') + '>' +
          '<button type="button" class="oaw3-ag-it' + (state.compute !== "local" && state.compute !== "browser-linux" ? ' on' : '') + '" data-3sethost="cloud"><span class="oaw3-ag-it-ic">' + CAP_IC.cloud + '</span><span class="oaw3-ag-it-txt"><b>Aitherium Cloud</b><small>Runs in sovereign cloud</small></span>' + (state.compute !== "local" && state.compute !== "browser-linux" ? '<span class="oaw3-ag-it-chk">✓</span>' : '') + '</button>' +
          '<button type="button" class="oaw3-ag-it' + (state.compute === "local" ? ' on' : '') + '" data-3sethost="local"><span class="oaw3-ag-it-ic">' + CAP_IC.pc + '</span><span class="oaw3-ag-it-txt"><b>My own PC</b><small>Local GPU / awdk · 0 cloud egress</small></span>' + (state.compute === "local" ? '<span class="oaw3-ag-it-chk">✓</span>' : '') + '</button>' +
          '<button type="button" class="oaw3-ag-it' + (state.compute === "browser-linux" ? ' on' : '') + '" data-3sethost="browser-linux"><span class="oaw3-ag-it-ic">' + CAP_IC.term + '</span><span class="oaw3-ag-it-txt"><b>awnix Linux (In-Browser)</b><small>Sandboxed WebAssembly shell</small></span>' + (state.compute === "browser-linux" ? '<span class="oaw3-ag-it-chk">✓</span>' : '') + '</button>' +
          '<div class="oaw3-ag-pop-div"></div>' +
          '<button type="button" class="oaw3-ag-it" data-3connectmodal="1"><span class="oaw3-ag-it-ic">' + CAP_IC.term + '</span><span class="oaw3-ag-it-txt"><b>Connect PC / MCP Host</b></span><span style="opacity:.5">›</span></button>' +
        '</div>';
      // Pure Workspace selector popover (strictly picking active workspace — workspace tools live in separate Workspace Tools menu!)
      var wsPop =
        '<div class="oaw3-cap-pop" id="oaw3WsPop" style="display:flex;flex-direction:column;max-height:min(320px,50dvh);overflow:hidden"' + (state.wsMenuOpen ? '' : ' hidden') + '>' +
          '<div class="oaw3-ag-pop-hd">Select Workspace</div>' +
          (wsList.length > 5
            ? '<div style="padding:4px 6px 6px"><input type="search" id="oaw3WsFilter" value="' + esc(state.wsFilterQ || "") + '" placeholder="Filter workspaces…" aria-label="Filter workspaces" style="width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-size:12px"></div>'
            : '') +
          '<div style="overflow-y:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:1px">' +
            (wsShown.length
              ? wsShown.map(function (w) {
                  var on = state.wsScoped !== false && w.slug === state.slug;
                  return '<button type="button" class="oaw3-ag-it' + (on ? ' on' : '') + '" data-3pickws="' + esc(w.slug) + '"><span class="oaw3-ag-it-ic">' + CAP_IC.folder + '</span><span class="oaw3-ag-it-txt"><b>' + esc(w.name) + '</b></span>' + (on ? '<span class="oaw3-ag-it-chk">✓</span>' : '') + '</button>';
                }).join("")
              : '<div style="padding:10px 8px;font-size:12px;color:var(--muted)">No matching workspaces</div>') +
          '</div>' +
          '<div class="oaw3-ag-pop-div"></div>' +
          '<button type="button" class="oaw3-ag-it' + (state.wsScoped === false ? ' on' : '') + '" data-3pickws="__none__"><span class="oaw3-ag-it-ic">' + CAP_IC.none + '</span><span class="oaw3-ag-it-txt"><b>No Workspace</b></span>' + (state.wsScoped === false ? '<span class="oaw3-ag-it-chk">✓</span>' : '') + '</button>' +
        '</div>';
      // Dedicated Workspace Tools & Creation menu (separate from workspace selection!)
      var wsActPop =
        '<div class="oaw3-cap-pop" id="oaw3WsActPop"' + (state.wsActMenuOpen ? '' : ' hidden') + '>' +
          '<div class="oaw3-ag-pop-hd">' + esc(state.wsScoped !== false && state.wsName ? (state.wsName + " · Tools") : "Workspace Tools") + '</div>' +
          (state.wsScoped !== false && state.wsName
            ? '<button type="button" class="oaw3-ag-it" data-act="project" data-p="' + esc(state.wsName) + '"><span class="oaw3-ag-it-ic">' + CAP_IC.folder + '</span><span class="oaw3-ag-it-txt"><b>Open ' + esc(state.wsName) + ' Space →</b><small>Updates, Docs, Tasks, Apps &amp; OS</small></span></button>' +
              '<button type="button" class="oaw3-ag-it" data-3openwb="docs" data-3docsrc="1"><span class="oaw3-ag-it-ic">' + CAP_IC.cloud + '</span><span class="oaw3-ag-it-txt"><b>Docs &amp; GitHub Sync</b><small>Import &amp; mirror repository docs</small></span></button>' +
              '<button type="button" class="oaw3-ag-it" data-3openwb="artifact"><span class="oaw3-ag-it-ic">' + CAP_IC.grid + '</span><span class="oaw3-ag-it-txt"><b>Artifacts</b><small>Plans &amp; walkthroughs</small></span></button>' +
              '<button type="button" class="oaw3-ag-it" data-3openwb="automations"><span class="oaw3-ag-it-ic">' + CAP_IC.term + '</span><span class="oaw3-ag-it-txt"><b>Automations</b><small>Scheduled prompts &amp; repo sync</small></span></button>' +
              '<div class="oaw3-ag-pop-div"></div>'
            : '') +
          '<button type="button" class="oaw3-ag-it" data-act="openworkspaceshub"><span class="oaw3-ag-it-ic">' + CAP_IC.folder + '</span><span class="oaw3-ag-it-txt"><b>Browse All Workspaces…</b></span><span style="opacity:.5">›</span></button>' +
          '<button type="button" class="oaw3-ag-it" data-act="newproject"><span class="oaw3-ag-it-ic">' + CAP_IC.plus + '</span><span class="oaw3-ag-it-txt"><b>New Workspace</b></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3createhome="1"><span class="oaw3-ag-it-ic">' + CAP_IC.plus + '</span><span class="oaw3-ag-it-txt"><b>Create Private Home (HomeOS)</b></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3connectmodal="1"><span class="oaw3-ag-it-ic">' + CAP_IC.cloud + '</span><span class="oaw3-ag-it-txt"><b>Connect GitHub / Mesh</b></span><span style="opacity:.5">›</span></button>' +
        '</div>';
      capTop.innerHTML =
        '<div class="oaw3-cap-wrap">' +
          '<button type="button" class="oaw3-cap-pill' + (state.hostMenuOpen ? ' on' : '') + '" data-3hostmenu="1" aria-expanded="' + (state.hostMenuOpen ? 'true' : 'false') + '">' +
            (state.compute === "local" ? CAP_IC.pc : state.compute === "browser-linux" ? CAP_IC.term : CAP_IC.cloud) +
            '<span>' + esc(hostLbl) + '</span><span style="opacity:.55;font-size:10px">▾</span>' +
          '</button>' + hostPop +
        '</div>' +
        '<div class="oaw3-cap-wrap">' +
          '<button type="button" class="oaw3-cap-pill' + (state.wsMenuOpen ? ' on' : '') + '" data-3wsmenu="1" aria-expanded="' + (state.wsMenuOpen ? 'true' : 'false') + '" title="Select active workspace">' +
            CAP_IC.folder + '<span>' + esc(curWsLbl) + '</span><span style="opacity:.55;font-size:10px">▾</span>' +
          '</button>' + wsPop +
        '</div>' +
        '<div class="oaw3-cap-wrap">' +
          '<button type="button" class="oaw3-cap-pill' + (state.wsActMenuOpen ? ' on' : '') + '" data-3wsactmenu="1" aria-expanded="' + (state.wsActMenuOpen ? 'true' : 'false') + '" title="Workspace tools, Docs sync, Automations &amp; New Workspace">' +
            CAP_IC.grid + '<span>Workspace</span><span style="opacity:.55;font-size:10px">▾</span>' +
          '</button>' + wsActPop +
        '</div>' +
        '<button type="button" class="oaw3-cap-pill oaw3-cap-byoa" data-3connectmodal="1" aria-label="+ Connect Your Own Agent" title="Connect Claude Code, Codex, Cursor, Antigravity, Hermes, awdk, MCP, or A2A agent">' +
          CAP_IC.agent + '<span>+ Connect Your Own Agent</span>' +
        '</button>';
    }

    var emptyBelow = root.querySelector("#oaw3EmptyBelow");
    if (emptyBelow) {
      emptyBelow.innerHTML = isEmpty
        ? ((!ctx.signedIn && state.serverQuotaLoaded && rem === 0)
          ? '<p class="oaw3-empty-sub" data-3quotastate="exhausted" style="margin:6px auto 0;font-size:11.5px"><button type="button" class="oaw3-cta-link" data-3signup="1">Create a free account to keep asking</button> · 0 free searches left today.</p>'
          : '<p class="oaw3-empty-sub" style="margin:6px auto 0;font-size:11px;opacity:.7">openAW is open-source (AGPL-3.0) · HomeOS is free for personal use (BSL 1.1).</p>')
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
            '<button type="button" data-3installmodal="1" data-3closeacct="1"><span>Install AitherOS / My PC</span><span>⬇</span></button>' +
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
      var decOpenCount = allOpenDecisions().length + Number((state.wsMailCounts && state.wsMailCounts.unread) || 0) + Number((state.wsMailCounts && state.wsMailCounts.awaiting_awdecide) || 0);
      var askTitle = (state.chat.length && state.chat[0] && state.chat[0].text)
        ? String(state.chat[0].text).slice(0, 44)
        : String(state.wsName || "openAW");
      var askMenuItems =
        '<div class="space-more-sec">Conversation &amp; Artifacts</div>' +
        '<button type="button" class="space-more-it" data-3saveart="1"><span>📄 Save Chat as Artifact</span><span class="m-ext">MD</span></button>' +
        '<button type="button" class="space-more-it" data-3openwb="artifact"><span>📖 Open Artifacts</span><span class="m-ext">Pane</span></button>' +
        '<button type="button" class="space-more-it" data-3openwb="automations"><span>⏱ Automations &amp; Routines</span><span class="m-ext">Cron</span></button>' +
        '<button type="button" class="space-more-it" data-3feedback="1"><span>💬 Send Feedback</span><span class="m-ext">Report</span></button>' +
        '<div class="space-more-sec">Ask &amp; Agents</div>' +
        '<button type="button" class="space-more-it" id="oaw3ConnectBtn" data-3connectmodal="1"><span>+ Connect Agents &amp; MCP</span><span class="m-ext">MCP</span></button>' +
        '<button type="button" class="space-more-it" data-3createagent="1"><span>✦ Create Your Agent</span><span class="m-ext">Twin</span></button>' +
        '<button type="button" class="space-more-it" data-3installmodal="1"><span>⬇ Install AitherOS / My PC</span></button>' +
        (ctx.signedIn || decOpenCount > 0 ? '<button type="button" class="space-more-it" data-3tab="Mailbox"><span>✉ Workspace Mailbox</span>' + (decOpenCount > 0 ? '<span class="m-ext">' + decOpenCount + '</span>' : '') + '</button>' : '') +
        '<div class="space-more-sec">Developer</div>' +
        '<a class="space-more-it" href="/developers"><span>&lt;/&gt; Developer Docs</span><span class="m-ext">API</span></a>' +
        '<a class="space-more-it" href="/docs/agents"><span>📖 Agent Docs</span><span class="m-ext">Docs</span></a>' +
        '<a class="space-more-it" href="/mesh"><span>🌐 Sovereign Mesh &amp; A2A</span><span class="m-ext">Mesh</span></a>' +
        '<div class="space-more-sec">Appearance &amp; Account</div>' +
        '<button type="button" class="space-more-it" data-act="theme"><span>◐ Themes &amp; Colors</span><span class="m-ext">Theme</span></button>' +
        (ctx.signedIn
          ? '<button type="button" class="space-more-it" data-act="account"><span>⚙ Settings (@' + esc(userLogin || "account") + ')</span></button>' +
            '<button type="button" class="space-more-it" data-act="mcp"><span>🔑 API / MCP Tokens</span><span class="m-ext">PAT</span></button>' +
            '<button type="button" class="space-more-it" data-act="signout"><span>⎋ Sign out</span></button>'
          : '<button type="button" class="space-more-it" data-act="signin"><span>→ Sign in</span></button>' +
            '<button type="button" class="space-more-it" data-act="signup"><span>+ Create free account</span></button>');
      barHost.innerHTML =
        '<button type="button" class="ibtn only-m" data-act="drawer" aria-label="Open navigation">☰</button>' +
        '<button type="button" class="ibtn space-side-unpin" data-act="togglesidepin" title="Show sidebar" aria-label="Show sidebar">◧</button>' +
        '<button type="button" class="oaw3-ws-title" style="border:0;background:transparent;padding:0;cursor:pointer;text-align:left" data-act="project" data-p="' + esc(state.wsName || "openAW") + '" title="Open ' + esc(state.wsName || "openAW") + ' Space">' + esc(askTitle) + '</button>' +
        '<span style="margin-left:auto"></span>' +
        '<button type="button" class="oaw3-ib" data-act="openmessages" title="Messages &amp; A2A Agents (Monitor 2)" aria-label="Messages"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></button>' +
        '<details class="space-more"><summary class="oaw3-ib" aria-label="Connect, Docs and Account" title="Connect, Docs &amp; Account">⋮</summary><div class="space-more-menu" role="menu">' + askMenuItems + '</div></details>' +
        '<button type="button" class="oaw3-ib" data-act="wboverview" title="Overview" aria-label="Overview"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="7" y1="8" x2="17" y2="8"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="7" y1="16" x2="12" y2="16"/></svg></button>' +
        '<button type="button" class="oaw3-ib" data-act="wbtoggle" title="Toggle Right Workbench" aria-label="Toggle Right Workbench"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg></button>' +
        '<button type="button" class="oaw3-ib" data-3feedback="1" title="Send feedback" aria-label="Send feedback"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="15" r=".6" fill="currentColor"/></svg></button>';
    }

    var suiteBar = root.querySelector("#oaw3SuiteBar");
    if (suiteBar) {
      var showWsCtx = Boolean(state.wsScoped !== false && state.slug);
      suiteBar.hidden = !showWsCtx;
      if (showWsCtx) {
        var isHomeCtx = String(state.wsTag || "").indexOf("h/") === 0;
        var wsDocsCt = Array.isArray(state.wsDocs) ? state.wsDocs.length : 0;
        var wsTasksOpen = Array.isArray(state.wsTasks)
          ? state.wsTasks.filter(function (tk) { return tk && tk.status !== "done"; }).length
          : 0;
        var ctxBtn = function (nav, ic, lbl, ct) {
          return '<button type="button" class="oaw3-cap-pill" style="flex:none" data-3wsnav="' + nav + '"><span aria-hidden="true">' + ic + '</span><span>' + esc(lbl) + '</span>' + (ct ? '<span style="opacity:.65;font-size:10.5px">' + ct + '</span>' : '') + '</button>';
        };
        suiteBar.innerHTML =
          '<button type="button" class="oaw3-cap-pill" style="flex:none;font-weight:700" data-3wsnav="space" title="Open ' + esc(state.wsName || state.slug) + ' Space">' + esc(state.wsTag || ("w/" + state.slug)) + '</button>' +
          ctxBtn("space", "☰", "Updates", 0) +
          ctxBtn("os", isHomeCtx ? "✿" : "⊞", isHomeCtx ? "HomeOS" : "Apps & OS", 0) +
          ctxBtn("docs", "≡", isHomeCtx ? "Pages" : "Docs", wsDocsCt) +
          ctxBtn("tasks", "☑", "Tasks", wsTasksOpen) +
          ctxBtn("a2a", "✦", "Agents", 0) +
          ctxBtn("artifact", "📄", "Artifacts", 0) +
          ctxBtn("automations", "⏱", "Automations", 0) +
          ctxBtn("channels", "#", "Channels", 0) +
          (!isHomeCtx ? ctxBtn("chatter", "⇄", "Crosstalk", 0) : '') +
          '<button type="button" class="oaw3-cap-pill" style="flex:none" data-3wsactmenu="1" title="More workspace tools">More ▾</button>';
      } else {
        suiteBar.innerHTML = "";
      }
    }

    var attBar = root.querySelector("#oaw3AttBar");
    if (attBar) {
      var hasAtt = Boolean(state.attachments && state.attachments.length);
      attBar.hidden = !hasAtt;
      if (hasAtt) {
        attBar.innerHTML = state.attachments.map(function (a, ai) {
          var bytes = Number(a.byte_size || (a.content ? a.content.length : 0));
          var szLbl = bytes >= 1048576 ? ((bytes / 1048576).toFixed(1) + "MB") : (Math.max(1, Math.round(bytes / 1024)) + "KB");
          var privTag = a.pendingFile ? ' · private on send' : ' · private';
          return '<span class="oaw3-att-pill" title="Private to your account — uploaded only when you send"><span>🔒 ' + esc(a.name) + ' (' + szLbl + privTag + ')</span><button type="button" data-3rmatt="' + ai + '" aria-label="Remove attachment">×</button></span>';
        }).join("");
      }
    }

    var fl = root.querySelector("#oaw3Flow");
    if (fl) {
      var savedFlowTop = fl.scrollTop;
      fl.innerHTML = flowHtml;
      fl._oaw3ProgrammaticScroll = true;
      fl.scrollTop = savedFlowTop;
      syncFlowViewportAfterDraw(fl);
    }

    var qInp = root.querySelector("#oaw3Q");
    if (qInp) {
      if (state.prefillQ && !qInp.value) {
        qInp.value = state.prefillQ;
        state.prefillQ = "";
      }
      if (qInp.value) syncComposerHeight(qInp);
      qInp.placeholder = (state.agentCreator && state.agentCreator.active)
        ? (state.agentCreator.step === "goal"
          ? "What should your agent handle…"
          : "Refine your agent (rename, add search, save)…")
        : state.compute === "browser-linux" && state.mode === "ask"
        ? "Run a command in awnix Linux…"
        : state.mode === "research"
          ? "Deep Research with cited sources…"
          : state.mode === "agent"
            ? "Give your agent an autonomous task…"
            : state.mode === "build"
              ? (state.activeWfpApp ? ("Change " + state.activeWfpApp.title + "…") : "Describe an app to build & deploy…")
              : "Ask anything, @ to mention, / for actions";
    }

    var boxBar = root.querySelector("#oaw3BoxBar");
    var footHost = root.querySelector("#oaw3FootHost");
    if (footHost) { footHost.hidden = true; footHost.innerHTML = ""; }
    if (boxBar) {
      var baseModelOpts = state.chatModels.length
        ? state.chatModels
        : [
            { id: "aither-auto", label: "Aither Auto (Local)" },
            { id: "aitherzeal-35b", label: "AitherZeal 35B" },
            { id: "superintelligence-1", label: "Superintelligence 1" },
            { id: "bonsai2.5-27b", label: "Bonsai 2.5 27B" }
          ];
      var byoLlmOpts = allByoConnectors()
        .filter(function (c) { return c.kind === "llm" && c.enabled; })
        .map(function (c) {
          return {
            id: "byo:" + c.id,
            label: "BYO · " + c.name + (c.connection_mode === "browser_local" ? " (Local 0-egress)" : "")
          };
        });
      var modelOpts = byoLlmOpts.concat(baseModelOpts);
      var activeByoCount = allByoConnectors().filter(function (c) { return c.enabled; }).length;
      var curMode = state.mode || "ask";
      var AG_IC = {
        clip: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
        folder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
        at: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>',
        slash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="9" y1="15" x2="15" y2="9"/></svg>',
        globe: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 3.6 9A14 14 0 0 1 12 21a14 14 0 0 1-3.6-9A14 14 0 0 1 12 3z"/></svg>',
        spark: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 12l-6.1 3.2L12 21l-1.9-5.8L4 12l6.1-3.2L12 3z"/></svg>',
        search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
        swarm: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
        code: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
        cpu: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>',
        shield: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>'
      };
      var MODE_META = {
        ask: { ic: AG_IC.spark, lbl: "Ask", sub: "AI search that shows its sources" },
        research: { ic: AG_IC.search, lbl: "Research", sub: "Multi-source synthesis" },
        swarm: { ic: AG_IC.swarm, lbl: "Swarm", sub: ctx.signedIn ? "Multi-agent team" : "Multi-agent · Account" },
        build: { ic: AG_IC.code, lbl: "Build App", sub: "Live interactive web app" },
        agent: { ic: AG_IC.cpu, lbl: "Assistant (Preview)", sub: ctx.signedIn ? "Preview · works inside your Home" : "Preview · Account" }
      };
      var cm = MODE_META[curMode] || MODE_META.ask;
      var optSummary = String(state.chatModel || "").indexOf("byo:") === 0
        ? "BYO LLM"
        : (state.compute === "local" ? "My PC" : state.compute === "browser-linux" ? "awnix" : "Cloud");
      var optPopover =
        '<div class="oaw3-opt-pop" id="oaw3OptPop"' + (state.optionsOpen ? '' : ' hidden') + '>' +
          (!ctx.signedIn
            ? '<div class="oaw3-opt-row"><span style="color:var(--muted);font-weight:600">Usage</span><span>' +
                (quotaPending
                  ? 'Checking quota…'
                  : (rem === 0
                    ? '<button type="button" class="oaw3-cta-link" data-3signup="1">Create a free account to keep asking</button>'
                    : (rem + ' free left'))) +
              '</span></div>'
            : '') +
          (ctx.signedIn || byoLlmOpts.length
            ? (ctx.signedIn
                ? '<div class="oaw3-opt-row"><label for="oaw3ChatPersona">Spirit</label>' +
                    '<select class="oaw3-sel" id="oaw3ChatPersona" aria-label="Spirit persona">' +
                      '<option value="aither"' + (state.chatPersona === "aither" ? " selected" : "") + '>Aither</option>' +
                      '<option value="lyra"' + (state.chatPersona === "lyra" ? " selected" : "") + '>Lyra</option>' +
                      '<option value="demiurge"' + (state.chatPersona === "demiurge" ? " selected" : "") + '>Demiurge</option>' +
                      '<option value="atlas"' + (state.chatPersona === "atlas" ? " selected" : "") + '>Atlas</option>' +
                      '<option value="iris"' + (state.chatPersona === "iris" ? " selected" : "") + '>Iris</option>' +
                      '<option value="aeon"' + (state.chatPersona === "aeon" ? " selected" : "") + '>Aeon</option>' +
                    '</select></div>'
                : '') +
              '<div class="oaw3-opt-row"><label for="oaw3ChatModel">Model</label>' +
                '<select class="oaw3-sel" id="oaw3ChatModel" aria-label="Chat model">' +
                  modelOpts.map(function (mo) {
                    return '<option value="' + esc(mo.id) + '"' + (state.chatModel === mo.id ? " selected" : "") + '>' + esc(mo.label) + '</option>';
                  }).join("") +
                '</select></div>'
            : '') +
          '<div class="oaw3-opt-row"><label for="oaw3Compute">Runs on</label>' +
            '<select class="oaw3-sel" id="oaw3Compute" aria-label="Where answers run">' +
              '<option value="cloud"' + (state.compute !== "local" && state.compute !== "browser-linux" ? " selected" : "") + '>Aitherium Cloud</option>' +
              '<option value="local"' + (state.compute === "local" ? " selected" : "") + '>' + esc(pcOptionLabel) + '</option>' +
              '<option value="browser-linux"' + (state.compute === "browser-linux" ? " selected" : "") + '>awnix + awzeal (In-Browser)</option>' +
            '</select></div>' +
          '<div class="oaw3-opt-pills">' +
            (ctx.signedIn
              ? '<button type="button" class="oaw3-depth' + (state.useRag !== "off" && state.useRag !== false ? " on" : "") + '" data-3rag="1" title="Auto-engages Neurons / Nexus RAG when relevant">' + esc(flagLabel("Neurons", state.useRag)) + '</button>' +
                '<button type="button" class="oaw3-depth' + (state.useMicrosec !== "off" && state.useMicrosec !== false ? " on" : "") + '" data-3microsec="1" title="Auto-engages MicroSec STIX 2.1 on security/geopolitical queries">' + esc(flagLabel("MicroSec", state.useMicrosec)) + '</button>' +
                '<button type="button" class="oaw3-depth' + (state.useShadowbroker !== "off" && state.useShadowbroker !== false ? " on" : "") + '" data-3sb="1" title="Auto-engages ShadowBroker AitherNet OSINT">' + esc(flagLabel("ShadowBroker", state.useShadowbroker)) + '</button>' +
                '<button type="button" class="oaw3-depth' + (state.useSense ? " on" : "") + '" data-3sense="1">Sense</button>'
              : '') +
            '<button type="button" class="oaw3-depth' + ((state.activeTab === "Connectors" && state.rightOpen) || activeByoCount > 0 ? " on" : "") + '" data-3tab="Connectors">' + (activeByoCount ? ("Your Stack (" + activeByoCount + ")") : "Connect Your Stack") + '</button>' +
            '<button type="button" class="oaw3-depth" data-3installmodal="1">Install AitherOS / My PC</button>' +
          '</div>' +
        '</div>';
      var addPopover =
        '<div class="oaw3-ag-pop" id="oaw3AddPop"' + (state.addMenuOpen ? '' : ' hidden') + '>' +
          '<div class="oaw3-ag-pop-hd">Add Context</div>' +
          '<button type="button" class="oaw3-ag-it" data-3attach="1"><span class="oaw3-ag-it-ic">' + AG_IC.clip + '</span><span class="oaw3-ag-it-txt"><b>Files</b><small>Private · uploads on Send</small></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3openwb="docs" data-3docsrc="1"><span class="oaw3-ag-it-ic">' + AG_IC.folder + '</span><span class="oaw3-ag-it-txt"><b>Import Docs / Repo</b><small>.md, .docx, .xlsx, GitHub</small></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3insert="@' + esc(state.slug || "workspace") + ' "><span class="oaw3-ag-it-ic">' + AG_IC.folder + '</span><span class="oaw3-ag-it-txt"><b>Folder / Workspace</b></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3insert="@"><span class="oaw3-ag-it-ic">' + AG_IC.at + '</span><span class="oaw3-ag-it-txt"><b>Mentions</b></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3insert="/"><span class="oaw3-ag-it-ic">' + AG_IC.slash + '</span><span class="oaw3-ag-it-txt"><b>Actions &amp; Skills</b></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3openwb="browser"><span class="oaw3-ag-it-ic">' + AG_IC.globe + '</span><span class="oaw3-ag-it-txt"><b>Browser</b></span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3openwb="artifact"><span class="oaw3-ag-it-ic">' + AG_IC.spark + '</span><span class="oaw3-ag-it-txt"><b>Artifacts</b><small>Plans &amp; Walkthroughs</small></span></button>' +
          '<div class="oaw3-ag-pop-div"></div>' +
          '<button type="button" class="oaw3-ag-it" data-3syncgh="1"><span class="oaw3-ag-it-ic">' + AG_IC.code + '</span><span class="oaw3-ag-it-txt"><b>GitHub</b></span><span style="color:var(--accent);font-size:11px;font-weight:600">Sync</span></button>' +
          '<button type="button" class="oaw3-ag-it" data-3openwb="docs" data-3docsrc="1"><span class="oaw3-ag-it-ic">' + AG_IC.globe + '</span><span class="oaw3-ag-it-txt"><b>Drive &amp; Sources</b></span><span style="color:var(--accent);font-size:11px;font-weight:600">Connect</span></button>' +
        '</div>';
      var visibleModes = (curMode === "swarm" || state.devModesOpen)
        ? ["ask", "research", "swarm", "build", "agent"]
        : ["ask", "research", "build", "agent"];
      var modePopover =
        '<div class="oaw3-ag-pop" id="oaw3ModePop"' + (state.modeMenuOpen ? '' : ' hidden') + '>' +
          '<div class="oaw3-ag-pop-hd">Mode</div>' +
          visibleModes.map(function (mk) {
            var mm = MODE_META[mk];
            var on = (curMode === mk) || (mk === "ask" && !MODE_META[curMode]);
            return '<button type="button" class="oaw3-ag-it' + (on ? " on" : "") + '" data-3mode="' + mk + '">' +
              '<span class="oaw3-ag-it-ic">' + mm.ic + '</span>' +
              '<span class="oaw3-ag-it-txt"><b>' + esc(mm.lbl) + '</b><small>' + esc(mm.sub) + '</small></span>' +
              (on ? '<span class="oaw3-ag-it-chk">✓</span>' : '') +
            '</button>';
          }).join("") +
          '<div class="oaw3-ag-pop-div"></div>' +
          '<button type="button" class="oaw3-ag-it" data-3devmodes="1">' +
            '<span class="oaw3-ag-it-ic">' + AG_IC.swarm + '</span>' +
            '<span class="oaw3-ag-it-txt"><b>' + (state.devModesOpen ? 'Hide Developer Modes' : 'Developer Modes') + '</b><small>' + (state.devModesOpen ? 'Swarm visible (or type /swarm)' : 'Unlock Swarm mode (or type /swarm)') + '</small></span>' +
          '</button>' +
          (curMode === "research"
            ? '<div class="oaw3-ag-pop-div"></div><div style="display:flex;gap:6px;padding:4px 8px">' +
                '<button type="button" class="oaw3-depth' + (state.depth !== "standard" ? " on" : "") + '" data-3depth="quick">Quick</button>' +
                '<button type="button" class="oaw3-depth' + (state.depth === "standard" ? " on" : "") + '" data-3depth="standard">Standard</button>' +
              '</div>'
            : '') +
        '</div>';
      var sendBtnHtml = state.streamAbort
        ? '<button type="button" class="oaw3-go-circle is-stop" id="oaw3GoBtn" data-3stop="1" title="Stop" aria-label="Stop"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg></button>'
        : '<button type="submit" class="oaw3-go-circle" id="oaw3GoBtn" title="Send" aria-label="Send"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>';
      boxBar.innerHTML =
        '<div class="oaw3-ag-wrap">' +
          '<button type="button" class="oaw3-ag-plus' + (state.addMenuOpen ? " on" : "") + '" data-3addmenu="1" aria-expanded="' + (state.addMenuOpen ? "true" : "false") + '" title="Add Context" aria-label="Add Context">+</button>' +
          addPopover +
        '</div>' +
        '<div class="oaw3-ag-wrap">' +
          '<button type="button" class="oaw3-ag-trig' + (state.modeMenuOpen ? " on" : "") + '" data-3modemenu="1" aria-expanded="' + (state.modeMenuOpen ? "true" : "false") + '" title="Switch Mode"><span style="display:inline-flex">' + cm.ic + '</span><span>' + esc(cm.lbl) + '</span><span style="opacity:.55;font-size:10px">▾</span></button>' +
          modePopover +
        '</div>' +
        '<span style="flex:1"></span>' +
        '<div class="oaw3-opt-wrap">' +
          '<button type="button" class="oaw3-ag-trig oaw3-ag-trig-dim' + (state.optionsOpen ? " on" : "") + '" data-3opts="1" data-3quotapill="1" aria-expanded="' + (state.optionsOpen ? "true" : "false") + '" title="Compute, Model &amp; Options"><span style="display:inline-flex">' + AG_IC.shield + '</span><span>' + esc(optSummary) + (rem !== null ? (' · ' + rem + ' left') : '') + '</span></button>' +
          optPopover +
        '</div>' +
        sendBtnHtml;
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
        if (t && t.id === "oaw3WsFileIn" && t.files && t.files.length) {
          handleWorkspaceFilesUploadInput(t);
          return;
        }
        if (t && t.hasAttribute("data-3file")) {
          state.filePerms[t.getAttribute("data-3file")] = Boolean(t.checked);
          drawDock();
        }
      });
      dockEl.addEventListener("input", function (e) {
        var t = e.target;
        if (t && t.id === "oaw3MbSearch") {
          var pos = typeof t.selectionStart === "number" ? t.selectionStart : (t.value || "").length;
          state.mailboxQuery = t.value || "";
          drawDock();
          var nextIn = document.getElementById("oaw3MbSearch");
          if (nextIn) {
            try { nextIn.focus(); nextIn.setSelectionRange(pos, pos); } catch (_) {}
          }
        }
      });
      dockEl.addEventListener("keydown", function (e) {
        var t = e.target;
        if (!t || e.key !== "Enter" || e.shiftKey) return;
        if (t.id === "oaw3DecReplyIn") {
          e.preventDefault();
          var rBtn = dockEl.querySelector("[data-3decreply]");
          if (rBtn) rBtn.click();
        } else if (t.id === "oaw3DecTokIn") {
          e.preventDefault();
          var tokBtn = dockEl.querySelector("[data-3dectoksave]");
          if (tokBtn) tokBtn.click();
        }
      });
      dockEl.addEventListener("click", handleActionClick);
    }
    if (_globalBound) return;
    _globalBound = true;
    window.addEventListener("resize", function () { syncTabOverflowCue(); syncGlobalAskBounds(); syncComposerHeight(document.getElementById("oaw3Q")); }, { passive: true });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        var changed = false;
        if (state.optionsOpen) { state.optionsOpen = false; changed = true; }
        if (state.addMenuOpen) { state.addMenuOpen = false; changed = true; }
        if (state.modeMenuOpen) { state.modeMenuOpen = false; changed = true; }
        if (state.hostMenuOpen) { state.hostMenuOpen = false; changed = true; }
        if (state.wsMenuOpen) { state.wsMenuOpen = false; changed = true; }
        if (state.wsActMenuOpen) { state.wsActMenuOpen = false; changed = true; }
        if (state.acctMenuOpen) { state.acctMenuOpen = false; changed = true; }
        if (state.menuOpen) { state.menuOpen = false; changed = true; }
        if (state.historyOpen) { state.historyOpen = false; changed = true; draw(); return; }
        if (changed) syncMenusOnly();
      }
    });
    document.addEventListener("click", function (ev) {
      var t = ev && ev.target;
      var changed = false;
      if (state.optionsOpen && (!t || !t.closest || !t.closest(".oaw3-opt-wrap"))) {
        state.optionsOpen = false;
        changed = true;
      }
      if (state.addMenuOpen && (!t || !t.closest || !t.closest(".oaw3-ag-wrap"))) {
        state.addMenuOpen = false;
        changed = true;
      }
      if (state.modeMenuOpen && (!t || !t.closest || !t.closest(".oaw3-ag-wrap"))) {
        state.modeMenuOpen = false;
        changed = true;
      }
      if (state.hostMenuOpen && (!t || !t.closest || !t.closest(".oaw3-cap-wrap"))) {
        state.hostMenuOpen = false;
        changed = true;
      }
      if (state.wsMenuOpen && (!t || !t.closest || !t.closest(".oaw3-cap-wrap"))) {
        state.wsMenuOpen = false;
        changed = true;
      }
      if (state.wsActMenuOpen && (!t || !t.closest || !t.closest(".oaw3-cap-wrap"))) {
        state.wsActMenuOpen = false;
        changed = true;
      }
      if (state.acctMenuOpen && (!t || !t.closest || !t.closest(".oaw3-acct"))) {
        state.acctMenuOpen = false;
        changed = true;
      }
      if (state.menuOpen && (!t || !t.closest || !t.closest(".oaw3-menu"))) {
        state.menuOpen = false;
        changed = true;
      }
      if (changed) syncMenusOnly();
    });

    if (typeof MutationObserver !== "undefined") {
      try {
        var mo = new MutationObserver(function () { pushThemeToCopilot(); });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-surface", "data-accent", "data-scheme", "class", "style"] });
      } catch (_) {}
    }

    window.addEventListener("message", function (ev) {
      var d = ev.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "openaw:linux-ready" && ev.origin === window.location.origin) {
        var stRaw = String(d.status || "running").toLowerCase();
        var isBooting = stRaw === "booting" || stRaw === "starting";
        var isErr = stRaw === "error" || stRaw === "exited";
        state.linuxStatus = isBooting ? "booting" : (isErr ? "error" : "ready");
        var prevMeta = state.linuxMeta || {};
        state.linuxMeta = {
          status: stRaw,
          uname: d.uname || prevMeta.uname || "Linux 7.3.4+ aarch64",
          bootMs: typeof d.bootMs === "number" ? d.bootMs : (prevMeta.bootMs || 0),
          crossOriginIsolated: Boolean(d.crossOriginIsolated),
          workspace: d.workspace || state.slug,
          distro: d.distro || d.rootfs || prevMeta.distro || "",
          awzealBackend: d.awzealBackend || d.backend || prevMeta.awzealBackend || "",
          awzealLoaded: d.awzealLoaded != null ? Boolean(d.awzealLoaded) : Boolean(prevMeta.awzealLoaded),
          awzealModel: d.awzealModel || d.model || prevMeta.awzealModel || ""
        };
        if (d.awzealBackend || d.backend || d.awzealLoaded != null || d.awzealModel || d.model) {
          var baseAz = state.awzealMeta || {};
          state.awzealMeta = Object.assign({}, baseAz, {
            backend: d.awzealBackend || d.backend || baseAz.backend || "",
            loaded: d.awzealLoaded != null ? Boolean(d.awzealLoaded) : Boolean(baseAz.loaded),
            model: d.awzealModel || d.model || baseAz.model || "",
            crossOriginIsolated: Boolean(d.crossOriginIsolated)
          });
        }
        if (!isBooting) {
          var waiters = state.linuxReadyWaiters.slice();
          state.linuxReadyWaiters = [];
          waiters.forEach(function (w) {
            if (w.timer) clearTimeout(w.timer);
            if (isErr) w.reject(new Error(d.error || ("awnix Linux 7 kernel status: " + stRaw)));
            else w.resolve(state.linuxMeta);
          });
          if (!isErr) syncWorkspaceToLinuxFrame();
        }
        drawDock();
      } else if (d.type === "openaw:awzeal-status" && ev.origin === window.location.origin) {
        var prevAz = state.awzealMeta || {};
        state.awzealMeta = {
          status: String(d.status || d.state || prevAz.status || "ready").toLowerCase(),
          backend: String(d.backend || d.awzealBackend || prevAz.backend || ""),
          loaded: d.loaded != null ? Boolean(d.loaded) : (d.awzealLoaded != null ? Boolean(d.awzealLoaded) : Boolean(prevAz.loaded)),
          model: String(d.model || d.modelId || d.awzealModel || prevAz.model || ""),
          tokPerSec: typeof d.tokPerSec === "number" ? d.tokPerSec : (typeof d.tps === "number" ? d.tps : (typeof d.tokensPerSec === "number" ? d.tokensPerSec : prevAz.tokPerSec)),
          progress: typeof d.progress === "number" ? d.progress : prevAz.progress,
          webgpu: d.webgpu != null ? Boolean(d.webgpu) : prevAz.webgpu,
          wasm: d.wasm != null ? Boolean(d.wasm) : prevAz.wasm,
          crossOriginIsolated: d.crossOriginIsolated != null ? Boolean(d.crossOriginIsolated) : prevAz.crossOriginIsolated,
          error: d.error ? String(d.error) : ""
        };
        if (state.linuxMeta) {
          if (state.awzealMeta.backend) state.linuxMeta.awzealBackend = state.awzealMeta.backend;
          state.linuxMeta.awzealLoaded = state.awzealMeta.loaded;
          if (state.awzealMeta.model) state.linuxMeta.awzealModel = state.awzealMeta.model;
        }
        drawDock();
      } else if (d.type === "openaw:linux-synced" && ev.origin === window.location.origin) {
        if (d.workspace) state.linuxWorkspaceSynced = String(d.workspace);
      } else if (d.__openaw_sandbox_ready === 1 && ev.source === (document.getElementById("oaw3ArtSandbox") || {}).contentWindow && (ev.origin === "null" || ev.origin === window.location.origin)) {
        syncArtifactSandboxFrame();
      } else if (d.type === "openaw:linux-result" && ev.origin === window.location.origin && d.id) {
        var pend = state.linuxPendingExecs[d.id];
        if (pend) {
          if (pend.timer) clearTimeout(pend.timer);
          delete state.linuxPendingExecs[d.id];
          pend.resolve(d);
        }
      } else if (d.type === "awcopilot:ready") {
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
        var insideMenu = t && t.closest && t.closest(".oaw3-menu");
        if (!insideMenu && !hitMenuTrigger) {
          state.menuOpen = false;
          changed = true;
        }
      }
      if (changed) syncMenusOnly();
    }, false);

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
    var srcSum = e.target.closest && e.target.closest("summary[data-3togglesrcs]");
    if (srcSum) {
      var sIdxToggle = parseInt(srcSum.getAttribute("data-3togglesrcs"), 10);
      var detEl = srcSum.closest("details.oaw3-srcs");
      if (state.chat[sIdxToggle] && detEl) {
        state.chat[sIdxToggle]._sourcesOpen = !detEl.open;
      }
      return;
    }
    var citEl = e.target.closest && e.target.closest(".oaw3-cit");
    if (citEl) {
      var ansCard = citEl.closest(".oaw3-ans");
      var detCard = ansCard && ansCard.querySelector("details.oaw3-srcs");
      if (detCard) {
        var cIdx = parseInt(detCard.getAttribute("data-3srcs-idx"), 10);
        detCard.open = true;
        if (state.chat[cIdx]) state.chat[cIdx]._sourcesOpen = true;
        var numMatch = /\[(\d{1,2})\]/.exec(citEl.textContent || "");
        if (numMatch) {
          var prevHls = detCard.querySelectorAll(".oaw3-src.hl");
          for (var hi = 0; hi < prevHls.length; hi++) prevHls[hi].classList.remove("hl");
          var targetSrc = detCard.querySelector('.oaw3-src[data-3src-num="' + numMatch[1] + '"]');
          if (targetSrc) {
            targetSrc.classList.add("hl");
            try { targetSrc.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) {}
          }
        }
      }
      return;
    }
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
    } else if (btn.id === "oaw3GoBtn" && !btn.hasAttribute("data-3stop")) {
      e.preventDefault();
      e.stopPropagation();
      var formGo = btn.closest("#oaw3Form");
      var inpGo = formGo && formGo.querySelector("#oaw3Q");
      var qGo = inpGo ? inpGo.value.trim() : "";
      if (qGo) {
        inpGo.value = "";
        syncComposerHeight(inpGo);
        submitQuestion(qGo);
      }
    } else if (btn.hasAttribute("data-3attach")) {
      state.addMenuOpen = false;
      syncMenusOnly();
      var fin = document.getElementById("oaw3FileIn");
      if (fin) fin.click();
    } else if (btn.hasAttribute("data-3devmodes")) {
      state.devModesOpen = !state.devModesOpen;
      draw();
      return;
    } else if (btn.hasAttribute("data-3insert")) {
      state.addMenuOpen = false;
      syncMenusOnly();
      var insTxt = btn.getAttribute("data-3insert") || "";
      var qBox = document.getElementById("oaw3Q");
      if (qBox) {
        qBox.value = (qBox.value ? (qBox.value + (/\s$/.test(qBox.value) ? "" : " ")) : "") + insTxt;
        syncComposerHeight(qBox);
        qBox.focus();
        if (insTxt === "@") {
          mentionActiveIdx = 0;
          renderMentionPop(qBox.value, qBox.value.length);
        } else if (insTxt === "/") {
          slashActiveIdx = 0;
          renderSlashPop(qBox.value);
        }
      }
    } else if (btn.hasAttribute("data-3wsnav")) {
      var navKind = btn.getAttribute("data-3wsnav") || "space";
      var navSlug = state.slug || "openaw";
      var navName = state.wsName || navSlug;
      var navHome = String(state.wsTag || "").indexOf("h/") === 0;
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
        if (navKind === "channels") {
          window.OpenAWWorkbench.openTab({ kind: "space", title: navName + (navHome ? " · Home" : " · Space"), slug: navSlug, channel: "general", isHome: navHome });
        } else if (navKind === "space") {
          window.OpenAWWorkbench.openTab({ kind: "space", title: navName + (navHome ? " · Home" : " · Space"), slug: navSlug, channel: "updates", isHome: navHome });
        } else if (navKind === "os") {
          window.OpenAWWorkbench.openTab({ kind: "os", title: navName + (navHome ? " · HomeOS" : " · OS"), slug: navSlug, isHome: navHome, osTier: navHome ? "homeos" : undefined });
        } else if (navKind === "docs") {
          window.OpenAWWorkbench.openTab({ kind: "docs", title: navName + (navHome ? " · Pages" : " · Docs"), slug: navSlug, isHome: navHome });
        } else if (navKind === "tasks") {
          window.OpenAWWorkbench.openTab({ kind: "tasks", title: navName + " · Tasks", slug: navSlug, isHome: navHome });
        } else if (navKind === "a2a") {
          window.OpenAWWorkbench.openTab({ kind: "a2a", title: navName + " · Agents", slug: navSlug, a2aScope: "workspace" });
        } else if (navKind === "artifact") {
          window.OpenAWWorkbench.openTab({ kind: "artifact", title: "Artifacts · " + navName, slug: navSlug });
        } else if (navKind === "automations") {
          window.OpenAWWorkbench.openTab({ kind: "automations", title: "Automations", slug: navSlug });
        } else if (navKind === "chatter") {
          window.OpenAWWorkbench.openTab({ kind: "chatter", title: navName + " · Crosstalk", slug: navSlug });
        }
      }
    } else if (btn.hasAttribute("data-3openwb")) {
      state.addMenuOpen = false;
      syncMenusOnly();
      var wbKind = btn.getAttribute("data-3openwb") || "browser";
      var wbTitles = { feed: "Feed", messenger: "Messenger", a2a: "A2A Agent Threads", os: "AitherOS Living Desktop", terminal: "Terminal (awnix)", browser: "Browser", docs: "Docs · w/" + (state.slug || "openaw"), artifact: "Artifacts", automations: "Automations" };
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
        window.OpenAWWorkbench.openTab({ kind: wbKind, title: wbTitles[wbKind] || wbKind, slug: state.slug || "openaw", openSources: btn.hasAttribute("data-3docsrc") });
      }
    } else if (btn.hasAttribute("data-3syncgh")) {
      state.addMenuOpen = false;
      syncMenusOnly();
      executeSlashCommand("sync-github", "");
    } else if (btn.hasAttribute("data-3feedback")) {
      openFeedbackModal();
    } else if (btn.hasAttribute("data-3saveart")) {
      saveConversationAsArtifact("");
    } else if (btn.hasAttribute("data-3wsupload")) {
      var wsFin = document.getElementById("oaw3WsFileIn");
      if (wsFin) wsFin.click();
    } else if (btn.hasAttribute("data-3delwsfile")) {
      var delFid = btn.getAttribute("data-3delwsfile");
      if (delFid) {
        apiJson("/api/workspaces/" + encodeURIComponent(state.slug || "openaw") + "/files/" + encodeURIComponent(delFid), { method: "DELETE" })
          .then(function (r) {
            if (r && r.ok) {
              state.wsFiles = (state.wsFiles || []).filter(function (f) { return f.id !== delFid; });
              state.wsFileNotice = "File deleted.";
              drawDock();
            }
          }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3rmatt")) {
      var aIdx = parseInt(btn.getAttribute("data-3rmatt"), 10);
      if (!isNaN(aIdx)) { state.attachments.splice(aIdx, 1); draw(); }
    } else if (btn.hasAttribute("data-3runlinux")) {
      var preRun = btn.closest("pre");
      var codeRunEl = preRun && preRun.querySelector("code");
      var langRun = btn.getAttribute("data-3lang") || "sh";
      if (codeRunEl) {
        var rawCode = codeRunEl.textContent || "";
        var wrappedCmd = wrapCodeBlockForLinux(rawCode, langRun);
        if (wrappedCmd) {
          runBrowserLinuxCommand(wrappedCmd, {
            pushUserMsg: true,
            userLabel: "Run in awnix (" + langRun + ")"
          });
        }
      }
    } else if (btn.hasAttribute("data-3rerunlinux")) {
      var rrIdx = parseInt(btn.getAttribute("data-3rerunlinux"), 10);
      var rrMsg = state.chat[rrIdx];
      if (rrMsg && rrMsg.linuxRun && rrMsg.linuxRun.command) {
        runBrowserLinuxCommand(rrMsg.linuxRun.command, {
          pushUserMsg: true,
          userLabel: "awnix: " + rrMsg.linuxRun.command
        });
      }
    } else if (btn.hasAttribute("data-3copycode")) {
      var pre = btn.closest("pre");
      var codeEl = pre && pre.querySelector("code");
      if (codeEl && navigator.clipboard) {
        navigator.clipboard.writeText(codeEl.textContent || "").then(function () {
          btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = "Copy"; }, 1400);
        }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3savetohome")) {
      var sIdx = parseInt(btn.getAttribute("data-3savetohome"), 10);
      openSaveToHomeModal(sIdx);
    } else if (btn.hasAttribute("data-3copymsg")) {
      var mIdx = parseInt(btn.getAttribute("data-3copymsg"), 10);
      var msgObj = state.chat[mIdx];
      if (msgObj && msgObj.text && navigator.clipboard) {
        navigator.clipboard.writeText(msgObj.text).then(function () {
          btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = "Copy"; }, 1400);
        }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3fork")) {
      var fIdx = parseInt(btn.getAttribute("data-3fork"), 10);
      if (!isNaN(fIdx) && fIdx >= 0) {
        var sliced = state.chat.slice(0, fIdx + 1).map(function (item) { return Object.assign({}, item); });
        var firstU = sliced.find(function (item) { return item && item.me; });
        var baseTitle = (firstU && firstU.me ? String(firstU.me) : "Conversation").slice(0, 48);
        var forkTitle = "Fork: " + baseTitle;
        var forkId = "g_fork_" + Date.now().toString(36);
        var wsSlug = state.wsScoped === false ? "" : (state.slug || "openaw");
        var forkObj = {
          id: forkId,
          title: forkTitle,
          workspace: wsSlug,
          workspace_name: state.wsScoped === false ? "" : (state.wsName || wsSlug),
          workspace_tag: state.wsScoped === false ? "" : (state.wsTag || ("w/" + wsSlug)),
          updated_at: new Date().toISOString(),
          messages: sliced
        };
        var gList = readGuestThreads();
        gList.unshift(forkObj);
        writeGuestThreads(gList);
        state.threads = [forkObj].concat((state.threads || []).filter(function (t) { return t && t.id !== forkId; }));
        state.activeThreadId = forkId;
        state.chat = sliced;
        draw();
        notifyThreadsChanged();
        var qFk = document.getElementById("oaw3Q");
        if (qFk) setTimeout(function () { qFk.focus(); }, 20);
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
      e.stopPropagation();
      state.optionsOpen = !state.optionsOpen;
      state.addMenuOpen = false;
      state.modeMenuOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3addmenu")) {
      e.stopPropagation();
      state.addMenuOpen = !state.addMenuOpen;
      state.modeMenuOpen = false;
      state.optionsOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3modemenu")) {
      e.stopPropagation();
      state.modeMenuOpen = !state.modeMenuOpen;
      state.addMenuOpen = false;
      state.optionsOpen = false;
      state.hostMenuOpen = false;
      state.wsMenuOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3hostmenu")) {
      e.stopPropagation();
      state.hostMenuOpen = !state.hostMenuOpen;
      state.wsMenuOpen = false;
      state.wsActMenuOpen = false;
      state.addMenuOpen = false;
      state.modeMenuOpen = false;
      state.optionsOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3sethost")) {
      var nextHost = btn.getAttribute("data-3sethost") || "cloud";
      state.compute = nextHost;
      try { localStorage.setItem("openaw.compute", nextHost); } catch (_) {}
      state.hostMenuOpen = false;
      draw();
    } else if (btn.hasAttribute("data-3wsmenu")) {
      e.stopPropagation();
      state.wsMenuOpen = !state.wsMenuOpen;
      state.wsActMenuOpen = false;
      state.hostMenuOpen = false;
      state.addMenuOpen = false;
      state.modeMenuOpen = false;
      state.optionsOpen = false;
      syncMenusOnly();
      if (state.wsMenuOpen) {
        var wf = document.getElementById("oaw3WsFilter");
        if (wf) setTimeout(function () { wf.focus(); }, 10);
      }
    } else if (btn.hasAttribute("data-3wsactmenu")) {
      e.stopPropagation();
      state.wsActMenuOpen = !state.wsActMenuOpen;
      state.wsMenuOpen = false;
      state.hostMenuOpen = false;
      state.addMenuOpen = false;
      state.modeMenuOpen = false;
      state.optionsOpen = false;
      syncMenusOnly();
    } else if (btn.hasAttribute("data-3pickws")) {
      var pSlug = btn.getAttribute("data-3pickws") || "";
      state.wsMenuOpen = false;
      state.wsActMenuOpen = false;
      state.wsFilterQ = "";
      if (pSlug === "__none__") {
        state.wsScoped = false;
        draw();
      } else if (pSlug) {
        state.wsScoped = true;
        var hitWs = (state.ctx && Array.isArray(state.ctx.workspaces) ? state.ctx.workspaces : []).find(function (w) { return w.slug === pSlug; });
        state.slug = pSlug;
        state.wsName = (hitWs && hitWs.name) || pSlug;
        state.wsTag = (hitWs && hitWs.tag) || ("w/" + pSlug);
        draw();
      }
    } else if (btn.hasAttribute("data-3jumpturn")) {
      var tEl = document.getElementById("oaw3Turn_" + btn.getAttribute("data-3jumpturn"));
      if (tEl && typeof tEl.scrollIntoView === "function") {
        tEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } else if (btn.hasAttribute("data-3launchos")) {
      state.forceWsOs = true;
      state.rightOpen = true;
      state.activeTab = "Workspace";
      drawDock();
    } else if (btn.hasAttribute("data-3rag")) {
      state.useRag = cycleAutoFlag(state.useRag);
      draw();
    } else if (btn.hasAttribute("data-3sense")) {
      state.useSense = !state.useSense;
      draw();
    } else if (btn.hasAttribute("data-3microsec")) {
      state.useMicrosec = cycleAutoFlag(state.useMicrosec);
      draw();
    } else if (btn.hasAttribute("data-3createhome")) {
      if (state.ctx && typeof state.ctx.onCreateHome === "function") state.ctx.onCreateHome();
      else { var npBtn = document.querySelector('[data-act="newproject"]'); if (npBtn) npBtn.click(); }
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
      if (state.agentCreator) state.agentCreator.active = false;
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
    } else if (btn.hasAttribute("data-3byoopen")) {
      state.byoAddOpen = btn.getAttribute("data-3byoopen") === "1";
      state.byoNotice = "";
      drawDock();
    } else if (btn.hasAttribute("data-3byofilter")) {
      state.byoFilter = btn.getAttribute("data-3byofilter") || "all";
      drawDock();
    } else if (btn.hasAttribute("data-3byopreset")) {
      state.byoPresetId = btn.getAttribute("data-3byopreset") || "ollama-local";
      state.byoNotice = "";
      drawDock();
    } else if (btn.hasAttribute("data-3byosave")) {
      saveNewByoConnector(document.getElementById("oaw3GlobalDock"));
    } else if (btn.hasAttribute("data-3byoprobe")) {
      probeByoConnector(btn.getAttribute("data-3byoprobe"));
    } else if (btn.hasAttribute("data-3byotoggle")) {
      toggleByoConnector(btn.getAttribute("data-3byotoggle"));
    } else if (btn.hasAttribute("data-3byorm")) {
      deleteByoConnector(btn.getAttribute("data-3byorm"));
    } else if (btn.hasAttribute("data-3decnav")) {
      var dList = allOpenDecisions();
      var delta = parseInt(btn.getAttribute("data-3decnav"), 10) || 0;
      if (dList.length > 0) {
        state.decisionIdx = (state.decisionIdx + delta + dList.length) % dList.length;
        state.decisionNotice = "";
        drawDock();
      }
    } else if (btn.hasAttribute("data-3decdrawer")) {
      state.decisionDrawerOpen = !state.decisionDrawerOpen;
      drawDock();
    } else if (btn.hasAttribute("data-3decjump")) {
      var jIdx = parseInt(btn.getAttribute("data-3decjump"), 10) || 0;
      state.decisionIdx = Math.max(0, jIdx);
      state.decisionDrawerOpen = false;
      state.decisionNotice = "";
      drawDock();
    } else if (btn.hasAttribute("data-3decrefresh")) {
      state.decisionNotice = "";
      loadDecisionsData({ probeLocal: true });
    } else if (btn.hasAttribute("data-3declocaltoggle")) {
      state.decisionLocalEnabled = !state.decisionLocalEnabled;
      try { localStorage.setItem("openaw.local_decisions_v1", state.decisionLocalEnabled ? "1" : "0"); } catch (_) {}
      loadDecisionsData({ probeLocal: state.decisionLocalEnabled });
    } else if (btn.hasAttribute("data-3decadd")) {
      state.decisionAddOpen = btn.getAttribute("data-3decadd") === "1";
      state.decisionNotice = "";
      drawDock();
    } else if (btn.hasAttribute("data-3deccreate")) {
      saveNewWorkspaceDecision(document.getElementById("oaw3GlobalDock"));
    } else if (btn.hasAttribute("data-3dectokopen")) {
      state.decisionLocalTokenOpen = btn.getAttribute("data-3dectokopen") === "1";
      drawDock();
    } else if (btn.hasAttribute("data-3dectoksave")) {
      var tIn = document.getElementById("oaw3DecTokIn");
      setLocalHarnessToken(tIn ? tIn.value : "");
      state.decisionLocalTokenOpen = false;
      state.decisionNotice = getLocalHarnessToken() ? "Saved local harness token in tab memory (0 bytes sent to cloud)." : "Cleared local harness token.";
      loadDecisionsData({ probeLocal: true });
    } else if (btn.hasAttribute("data-3decans")) {
      answerWorkspaceOrLocalDecision(
        btn.getAttribute("data-3decans"),
        btn.getAttribute("data-3deckey") || "",
        btn.getAttribute("data-3declbl") || "",
        ""
      );
    } else if (btn.hasAttribute("data-3decreply")) {
      var rCid = btn.getAttribute("data-3decreply");
      var rCard = allOpenDecisions().find(function (c) { return c.id === rCid; });
      var rInp = document.getElementById("oaw3DecReplyIn");
      var rTxt = rInp ? rInp.value.trim() : "";
      if (rCard && rTxt) {
        if (rInp) rInp.value = "";
        var norm = rTxt.toLowerCase().replace(/[.!?,]+$/g, "").trim();
        var matchedOpt = (rCard.options || []).find(function (o) {
          return String(o.key || "").toLowerCase() === norm || String(o.label || "").toLowerCase() === norm;
        }) || null;
        if (!matchedOpt && /^(approve|allow|yes|ok|confirm|accept|proceed)$/i.test(norm)) {
          matchedOpt = (rCard.options || []).find(function (o) { return /^(approve|allow|yes|ok|confirm|accept)/i.test(String(o.key || o.label || "")); }) || null;
        } else if (!matchedOpt && /^(deny|reject|no|block|cancel|decline)$/i.test(norm)) {
          matchedOpt = (rCard.options || []).find(function (o) { return /^(deny|reject|no|block|cancel|decline)/i.test(String(o.key || o.label || "")); }) || null;
        }
        if (matchedOpt) {
          answerWorkspaceOrLocalDecision(rCard.id, matchedOpt.key, matchedOpt.label || matchedOpt.key, rTxt);
        } else {
          triggerDecisionActionInWorkspace(rCard, rTxt, "ask");
        }
      }
    } else if (btn.hasAttribute("data-3decfix")) {
      var fCid = btn.getAttribute("data-3decfix");
      var fCard = allOpenDecisions().find(function (c) { return c.id === fCid; });
      if (fCard) {
        triggerDecisionActionInWorkspace(fCard, "Go fix this end-to-end: diagnose the root cause, recommend the safest action, and produce the concrete fix.", (state.ctx && state.ctx.signedIn) ? "agent" : "ask");
      }
    } else if (btn.hasAttribute("data-3decsnooze")) {
      snoozeDecisionById(btn.getAttribute("data-3decsnooze"), 15);
    } else if (btn.hasAttribute("data-3deccopy")) {
      var cpCid = btn.getAttribute("data-3deccopy");
      var cpCard = allOpenDecisions().find(function (c) { return c.id === cpCid; });
      if (cpCard && navigator.clipboard) {
        var cpText = "[" + cpCard.id + " · " + (cpCard.host || cpCard.source) + "]\n" + cpCard.title + (cpCard.summary ? "\n" + cpCard.summary : "") + (cpCard.facts && cpCard.facts.length ? "\n" + cpCard.facts.map(function (f) { return "- " + f; }).join("\n") : "");
        navigator.clipboard.writeText(cpText).then(function () {
          btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = "Copy"; }, 1400);
        }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3mbfolder")) {
      state.mailboxFolder = btn.getAttribute("data-3mbfolder") || "needs_you";
      state.mailboxSelectedId = "";
      state.decisionNotice = "";
      loadDecisionsData({ probeLocal: state.mailboxFolder === "needs_you" });
    } else if (btn.hasAttribute("data-3mbsel")) {
      state.mailboxSelectedId = btn.getAttribute("data-3mbsel") || "";
      state.decisionNotice = "";
      if (state.mailboxSelectedId.indexOf("mail:") === 0) {
        var mSelId = state.mailboxSelectedId.slice(5);
        var mObj = (state.wsMailMessages || []).find(function (x) { return x && x.id === mSelId; });
        if (mObj && !Number(mObj.is_read)) {
          mObj.is_read = 1;
          runWorkspaceMailAction(mSelId, "patch", { is_read: 1 });
        }
      }
      drawDock();
    } else if (btn.hasAttribute("data-3mbcompose")) {
      state.mailboxComposeOpen = btn.getAttribute("data-3mbcompose") === "1";
      state.decisionAddOpen = false;
      state.decisionNotice = "";
      drawDock();
    } else if (btn.hasAttribute("data-3mbsend")) {
      sendWorkspaceMailCompose(document.getElementById("oaw3GlobalDock"), btn.getAttribute("data-3mbsend") === "1");
    } else if (btn.hasAttribute("data-3mbapprove")) {
      runWorkspaceMailAction(btn.getAttribute("data-3mbapprove"), "approve");
    } else if (btn.hasAttribute("data-3mbtotask")) {
      runWorkspaceMailAction(btn.getAttribute("data-3mbtotask"), "to-task");
    } else if (btn.hasAttribute("data-3mbarchive")) {
      runWorkspaceMailAction(btn.getAttribute("data-3mbarchive"), "patch", { folder: "archived", is_read: 1 });
    } else if (btn.hasAttribute("data-3mbreply")) {
      var rpId = btn.getAttribute("data-3mbreply");
      var rpMsg = (state.wsMailMessages || []).find(function (x) { return x && x.id === rpId; });
      if (rpMsg) {
        state.mailboxComposeTo = rpMsg.from_addr || "";
        state.mailboxComposeSubj = /^re:/i.test(String(rpMsg.subject || "")) ? rpMsg.subject : ("Re: " + (rpMsg.subject || ""));
        state.mailboxComposeBody = "\n\n---\nOn " + (rpMsg.created_at || "") + ", " + (rpMsg.from_addr || "") + " wrote:\n> " + String(rpMsg.body_text || "").slice(0, 600).replace(/\n/g, "\n> ");
        state.mailboxComposeOpen = true;
        drawDock();
      }
    } else if (btn.hasAttribute("data-3mbask")) {
      var askId = btn.getAttribute("data-3mbask");
      var askMsg = (state.wsMailMessages || []).find(function (x) { return x && x.id === askId; });
      if (askMsg) {
        state.mode = "ask";
        submitQuestion("Summarize this workspace email and draft a sharp reply:\nFrom: " + (askMsg.from_addr || "") + "\nSubject: " + (askMsg.subject || "") + "\n\n" + String(askMsg.body_text || "").slice(0, 2000));
      }
    } else if (btn.hasAttribute("data-3mbinboundtest")) {
      apiJson("/api/workspaces/" + encodeURIComponent(state.slug || "openaw") + "/mail/inbound-test", { method: "POST", body: "{}" })
        .then(function (r) {
          state.decisionNotice = r.ok ? "Delivered test inbound email to your workspace inbox." : ("Test inbound failed (HTTP " + r.status + ").");
          loadDecisionsData({ probeLocal: false });
        });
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
      e.stopPropagation();
      state.userPickedTab = true;
      openTab(btn.getAttribute("data-3tab"));
    } else if (btn.hasAttribute("data-3close")) {
      e.stopPropagation();
      closeTab(btn.getAttribute("data-3close"));
    } else if (btn.hasAttribute("data-3show")) {
      state.rightOpen = true;
      try { localStorage.setItem("openaw.3pane_dock_pref", "open"); } catch (_) {}
      draw();
    } else if (btn.hasAttribute("data-3hide")) {
      state.rightOpen = false;
      state.wide = false;
      try { localStorage.setItem("openaw.3pane_dock_pref", "closed"); } catch (_) {}
      draw();
    } else if (btn.hasAttribute("data-3wide")) {
      state.wide = !state.wide; draw();
    } else if (btn.hasAttribute("data-3createagent")) {
      startAgentCreator({ spaceSlug: btn.getAttribute("data-3agentfrom") || "" });
    } else if (btn.hasAttribute("data-3agtpl")) {
      var tplId = btn.getAttribute("data-3agtpl");
      var foundTpl = (agentCatalog().templates || AGENT_FALLBACK_CATALOG.templates).find(function (t) { return t.id === tplId; });
      if (foundTpl) {
        state.agentCreator.active = true;
        state.agentCreator.step = "ready";
        state.agentCreator.draft.role_template = foundTpl.id;
        state.agentCreator.draft.name = foundTpl.default_agent_name;
        state.agentCreator.draft.goal = foundTpl.default_goal;
        state.agentCreator.draft.autonomy_tier = foundTpl.default_tier;
        state.agentCreator.draft.superpowers = (foundTpl.default_superpowers || ["morning_brief"]).slice();
        state.agentCreator.notice = "";
        persistAgentCreatorDraft();
        pushOrRefreshAgentBuilderCard("Loaded **" + foundTpl.default_agent_name + "** (" + foundTpl.name + "). Tweak anything below or reply in chat, then test it live, save, or download.", false);
        var qAg = document.getElementById("oaw3Q"); if (qAg) qAg.focus();
      }
    } else if (btn.hasAttribute("data-3agstarters")) {
      state.agentCreator.active = true;
      state.agentCreator.step = "goal";
      pushOrRefreshAgentBuilderCard("Pick a starter below — or describe what you want in plain English.", false);
    } else if (btn.hasAttribute("data-3agtier")) {
      state.agentCreator.draft.autonomy_tier = btn.getAttribute("data-3agtier");
      persistAgentCreatorDraft();
      draw();
    } else if (btn.hasAttribute("data-3agspace")) {
      state.agentCreator.draft.space_slug = sanitizeAgentSpaceLocal(btn.getAttribute("data-3agspace") || "");
      persistAgentCreatorDraft();
      draw();
    } else if (btn.hasAttribute("data-3agopenws")) {
      var targetWs = sanitizeAgentSpaceLocal(btn.getAttribute("data-3agopenws") || "");
      if (targetWs && typeof ctx.onOpenSpaceAgents === "function") {
        ctx.onOpenSpaceAgents(targetWs);
      } else {
        openTab("ws:__agents__");
      }
    } else if (btn.hasAttribute("data-3agpower")) {
      var pid = btn.getAttribute("data-3agpower");
      var plist = state.agentCreator.draft.superpowers || [];
      var pIdx = plist.indexOf(pid);
      if (pIdx >= 0) { if (plist.length > 1) plist.splice(pIdx, 1); }
      else plist.push(pid);
      state.agentCreator.draft.superpowers = plist;
      persistAgentCreatorDraft();
      draw();
    } else if (btn.hasAttribute("data-3agtest")) {
      runAgentBuilderLiveTest();
    } else if (btn.hasAttribute("data-3agsave")) {
      saveAgentBuilderToAccount();
    } else if (btn.hasAttribute("data-3agdl")) {
      var dlFname = triggerAgentJsonDownload(state.agentCreator.draft);
      state.agentCreator.noticeErr = false;
      state.agentCreator.notice = "Downloaded " + dlFname + " — ready for Aither Android, Desktop (awdesk), or awdk.";
      draw();
    } else if (btn.hasAttribute("data-3agcopy")) {
      var manifestTxt = JSON.stringify(buildPortableAgentManifest(state.agentCreator.draft), null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(manifestTxt).then(function () {
          state.agentCreator.noticeErr = false;
          state.agentCreator.notice = "Copied portable agent JSON to clipboard.";
          draw();
        }, function () {});
      }
    } else if (btn.hasAttribute("data-3agload")) {
      var lid = btn.getAttribute("data-3agload");
      var savedHit = (state.agentCreator.savedAgents || []).find(function (x) { return x.id === lid; });
      if (savedHit) {
        state.agentCreator.active = true;
        state.agentCreator.step = "ready";
        state.agentCreator.draft.role_template = savedHit.role_template || "morning-ops";
        state.agentCreator.draft.name = savedHit.name;
        state.agentCreator.draft.goal = savedHit.goal;
        state.agentCreator.draft.autonomy_tier = savedHit.autonomy_tier;
        state.agentCreator.draft.superpowers = Array.isArray(savedHit.superpowers) && savedHit.superpowers.length ? savedHit.superpowers.slice() : ["morning_brief"];
        state.agentCreator.draft.space_slug = savedHit.space_slug || "";
        state.agentCreator.noticeErr = false;
        state.agentCreator.notice = "Loaded \"" + savedHit.name + "\" into chat.";
        persistAgentCreatorDraft();
        draw();
      }
    } else if (btn.hasAttribute("data-3agdel")) {
      deleteSavedPortalAgent(btn.getAttribute("data-3agdel"), btn.getAttribute("data-3agdelname") || "agent");
    } else if (btn.hasAttribute("data-3agexit")) {
      state.agentCreator.active = false;
      state.agentCreator.notice = "Exited builder — back in normal chat. Click any button above anytime to save or download.";
      state.agentCreator.noticeErr = false;
      draw();
    } else if (btn.hasAttribute("data-3build")) {
      state.mode = "build";
      state.activeWfpApp = null;
      state.hasEphemeralWork = true;
      state.userPickedTab = true;
      state.rightOpen = true;
      state.activeTab = state.activeArtifact ? "Artifact" : "Workspace";
      var bPrompt = btn.getAttribute("data-3build") || "";
      draw();
      var bInp = root.querySelector("#oaw3Q");
      if (bInp) { if (bPrompt) { bInp.value = bPrompt; syncComposerHeight(bInp); } bInp.focus(); }
    } else if (btn.hasAttribute("data-3artmode")) {
      state.artifactMode = btn.getAttribute("data-3artmode") === "source" ? "source" : "preview";
      drawDock();
    } else if (btn.hasAttribute("data-3artdl")) {
      var artDl = state.activeArtifact;
      if (artDl && (artDl.code || artDl.url)) {
        var ext = artDl.kind === "svg" ? "svg" : (artDl.kind === "html" || artDl.kind === "wfp") ? "html" : (artDl.lang || "txt");
        var dlText = artDl.code || ("<!-- Live URL: " + artDl.url + " -->");
        try {
          var blob = new Blob([dlText], { type: "text/plain;charset=utf-8" });
          var a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = String(artDl.title || "artifact").toLowerCase().replace(/[^a-z0-9-]+/g, "-") + "." + ext;
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        } catch (_) {}
      }
    } else if (btn.hasAttribute("data-3artlinux")) {
      var artLx = state.activeArtifact;
      if (artLx && artLx.code) {
        var lxCmd = wrapCodeBlockForLinux(artLx.code, artLx.lang || "sh");
        if (lxCmd) runBrowserLinuxCommand(lxCmd, { pushUserMsg: true, userLabel: "Run artifact in awnix" });
      }
    } else if (btn.hasAttribute("data-3artdeploy")) {
      var artDep = state.activeArtifact;
      state.userPickedTab = true;
      state.forceWsOs = true;
      state.rightOpen = true;
      state.activeTab = "Workspace";
      drawDock();
      try {
        var payloadDep = {
          type: "openaw:app_deployed",
          workspace: state.slug,
          app: { title: (artDep && artDep.title) || "Artifact App", url: (artDep && artDep.url) || "", html: (artDep && artDep.code) || "", slug: (artDep && artDep.id) || "artifact" }
        };
        window.postMessage(payloadDep, window.location.origin);
        document.querySelectorAll("#oaw3WsHost iframe").forEach(function (ifr) {
          if (ifr.contentWindow) {
            ifr.contentWindow.postMessage(payloadDep, "*");
            ifr.contentWindow.postMessage({ type: "openaw:dynamic_ui", workspace: state.slug, title: payloadDep.app.title, url: payloadDep.app.url, html: payloadDep.app.html }, "*");
          }
        });
      } catch (_) {}
    } else if (btn.hasAttribute("data-3openartifact")) {
      var aId = btn.getAttribute("data-3openartifact");
      var foundArt = (state.artifacts || []).find(function (x) { return x.id === aId; });
      if (foundArt) {
        registerAndRevealArtifact(foundArt, true);
        drawDock();
      }
    } else if (btn.hasAttribute("data-3installmodal")) {
      state.optionsOpen = false;
      state.acctMenuOpen = false;
      syncMenusOnly();
      openInstallModal();
    } else if (btn.hasAttribute("data-3connectmodal")) {
      state.optionsOpen = false;
      state.acctMenuOpen = false;
      state.menuOpen = false;
      syncMenusOnly();
      openConnectModal(btn.getAttribute("data-3connecttab") || "");
    } else if (btn.hasAttribute("data-3navmain")) {
      var navUrl = btn.getAttribute("data-3navmain") || "/feed";
      try { window.location.assign(navUrl); } catch (_) { window.location.href = navUrl; }
    } else if (btn.hasAttribute("data-3pairpc")) {
      openInstallModal();
    } else if (btn.hasAttribute("data-3openwfpos")) {
      var wfpUrl = btn.getAttribute("data-3openwfpos") || "";
      var wfpTitle = btn.getAttribute("data-3wfptitle") || "Live App";
      state.userPickedTab = true;
      state.forceWsOs = true;
      state.rightOpen = true;
      state.activeTab = "Workspace";
      draw();
      try {
        var osFr = document.querySelector("#oaw3WsHost iframe");
        if (osFr && osFr.contentWindow) {
          osFr.contentWindow.postMessage({ type: "openaw:app_deployed", workspace: state.slug, app: { title: wfpTitle, url: wfpUrl } }, "*");
        }
      } catch (_) {}
    } else if (btn.hasAttribute("data-3copyurl")) {
      var uCopy = btn.getAttribute("data-3copyurl") || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(uCopy).then(function () { btn.textContent = "Copied!"; setTimeout(function () { btn.textContent = "Copy Share Link"; }, 1800); }).catch(function () {});
      }
    } else if (btn.hasAttribute("data-3mode")) {
      state.mode = btn.getAttribute("data-3mode");
      state.modeMenuOpen = false;
      if (state.mode === "build") {
        state.hasEphemeralWork = true;
        state.userPickedTab = true;
        state.rightOpen = true;
        state.activeTab = state.activeArtifact ? "Artifact" : "Workspace";
      }
      draw();
      var inp = document.getElementById("oaw3Q"); if (inp) inp.focus();
    } else if (btn.hasAttribute("data-3depth")) {
      state.depth = btn.getAttribute("data-3depth"); state.modeMenuOpen = false; draw();
    } else if (btn.hasAttribute("data-3ask")) {
      state.addMenuOpen = false;
      state.modeMenuOpen = false;
      state.mode = "ask";
      if (state.agentCreator) state.agentCreator.active = false;
      submitQuestion(btn.getAttribute("data-3ask"));
    } else if (btn.hasAttribute("data-3say")) {
      state.addMenuOpen = false;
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

  function handleWorkspaceFilesUploadInput(t) {
    var wsPicked = Array.prototype.slice.call(t.files || [], 0, 6);
    t.value = "";
    if (!wsPicked.length) return;
    if (!(state.ctx && state.ctx.signedIn)) {
      state.wsFileNotice = "Sign in to upload files to " + state.wsTag + ".";
      drawDock();
      return;
    }
    state.wsFileUploading = true;
    state.wsFileNotice = "Uploading " + wsPicked.length + (wsPicked.length === 1 ? " file…" : " files…");
    drawDock();
    Promise.all(wsPicked.map(function (file) {
      if (file.size > 10 * 1024 * 1024) return Promise.resolve({ err: file.name + " exceeds 10 MB" });
      var fd = new FormData();
      fd.append("file", file, file.name || "file");
      return fetch("/api/workspaces/" + encodeURIComponent(state.slug || "openaw") + "/files", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-OpenAW-CSRF": "1", Accept: "application/json" },
        body: fd
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, data: j }; }); })
        .catch(function (err) { return { err: String((err && err.message) || "Upload failed") }; });
    })).then(function (results) {
      state.wsFileUploading = false;
      var uploaded = [];
      var errs = [];
      results.forEach(function (r) {
        if (r && r.ok && r.data && r.data.file) uploaded.push(r.data.file);
        else if (r && r.err) errs.push(r.err);
        else if (r && r.data && r.data.error && r.data.error.message) errs.push(r.data.error.message);
      });
      if (uploaded.length) {
        state.wsFiles = uploaded.concat(state.wsFiles || []);
        state.wsFileNotice = "Uploaded " + uploaded.length + (uploaded.length === 1 ? " file" : " files") + " to " + state.wsTag + ".";
      } else {
        state.wsFileNotice = errs[0] || "Could not upload file.";
      }
      drawDock();
    });
  }

  function openFeedbackModal() {
    var existing = document.getElementById("oaw3FeedbackModal");
    if (existing) existing.remove();
    var ov = document.createElement("div");
    ov.id = "oaw3FeedbackModal";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Send feedback");
    ov.style.cssText = "position:fixed;inset:0;z-index:460;background:rgba(4,5,8,.72);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px";
    ov.innerHTML =
      '<form id="oaw3FbForm" style="width:min(440px,100%);background:var(--sheet,var(--side));border:1px solid var(--line-strong,var(--line));border-radius:16px;padding:20px;box-shadow:0 24px 64px rgba(0,0,0,.55);display:flex;flex-direction:column;gap:12px;color:var(--ink)">' +
        '<h3 style="margin:0;font-size:18px;font-weight:700">Send feedback</h3>' +
        '<select name="fb_cat" required aria-label="What is the issue?" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit">' +
          '<option value="">What\'s the issue?</option>' +
          '<option value="bug">Bug or broken UI</option>' +
          '<option value="chat_quality">Answer or agent quality</option>' +
          '<option value="mobile">Mobile layout or navigation</option>' +
          '<option value="docs_sync">Docs, GitHub sync, or connectors</option>' +
          '<option value="privacy">Privacy or permissions</option>' +
          '<option value="feature">Feature request</option>' +
        '</select>' +
        '<textarea name="fb_details" rows="5" required maxlength="4000" aria-label="Feedback details" placeholder="Tell us more" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;resize:vertical"></textarea>' +
        '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer"><input type="checkbox" name="fb_email"><span>We may email you for more information or updates</span></label>' +
        '<div style="padding:10px 12px;border-radius:10px;background:var(--hover);font-size:11.5px;color:var(--muted);line-height:1.45">Details of this conversation (workspace w/' + esc(state.slug || "openaw") + ', mode ' + esc(state.mode || "ask") + ', route ' + esc(location.pathname || "/") + ') will be included in the report.</div>' +
        '<div id="oaw3FbStatus" role="status" aria-live="polite" style="font-size:12px;color:var(--muted);min-height:16px"></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px">' +
          '<button type="button" class="oaw3-btn" data-fbclose="1">Cancel</button>' +
          '<button type="submit" class="oaw3-btn pri">Send</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(ov);
    var closeFb = function () {
      document.removeEventListener("keydown", onFbKey);
      if (ov.parentNode) ov.parentNode.removeChild(ov);
    };
    var onFbKey = function (ev) {
      if (ev.key === "Escape") closeFb();
    };
    document.addEventListener("keydown", onFbKey);
    ov.addEventListener("click", function (ev) {
      if (ev.target === ov || ev.target.closest("[data-fbclose]")) closeFb();
    });
    var form = ov.querySelector("#oaw3FbForm");
    if (form) {
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var cat = (form.querySelector('[name="fb_cat"]') || {}).value || "";
        var det = ((form.querySelector('[name="fb_details"]') || {}).value || "").trim();
        var allowEmail = Boolean((form.querySelector('[name="fb_email"]') || {}).checked);
        var stEl = ov.querySelector("#oaw3FbStatus");
        var subBtn = form.querySelector('button[type="submit"]');
        if (!cat || !det) return;
        if (subBtn) subBtn.disabled = true;
        if (stEl) stEl.textContent = "Sending feedback…";
        fetch("/api/feedback", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", Accept: "application/json" },
          body: JSON.stringify({
            category: cat,
            details: det,
            allow_email: allowEmail,
            context: { workspace: state.slug || "openaw", mode: state.mode || "ask", model: state.chatModel || "", compute: state.compute || "cloud", path: location.pathname + location.hash }
          })
        }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, data: j }; }); })
          .then(function (res) {
            if (res.ok) {
              if (stEl) stEl.textContent = "Feedback sent — thank you!";
              setTimeout(function () { ov.remove(); }, 900);
            } else {
              if (subBtn) subBtn.disabled = false;
              if (stEl) stEl.textContent = (res.data && res.data.error && res.data.error.message) || "Could not submit feedback.";
            }
          }).catch(function () {
            if (subBtn) subBtn.disabled = false;
            if (stEl) stEl.textContent = "Network error sending feedback.";
          });
      });
    }
  }

  function saveConversationAsArtifact(titleOverride) {
    if (!(state.ctx && state.ctx.signedIn)) {
      state.chat.push({ text: "Sign in to save conversation and workspace artifacts." });
      draw();
      return;
    }
    var title = String(titleOverride || "").trim() || ((state.chat[0] && (state.chat[0].me || state.chat[0].text)) ? String(state.chat[0].me || state.chat[0].text).slice(0, 72) : ("Conversation Artifact · w/" + (state.slug || "openaw")));
    var mdLines = ["# " + title, ""];
    (state.chat || []).forEach(function (m) {
      if (m && m.me) mdLines.push("## Prompt\n\n" + m.me + "\n");
      else if (m && m.text) mdLines.push("## Response\n\n" + m.text + "\n");
    });
    fetch("/api/artifacts", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", Accept: "application/json" },
      body: JSON.stringify({
        title: title,
        kind: "walkthrough",
        project_slug: state.slug || "openaw",
        thread_id: state.activeThreadId || "",
        content_md: mdLines.join("\n")
      })
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, data: j }; }); })
      .then(function (res) {
        if (res.ok && res.data && res.data.artifact && window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
          window.OpenAWWorkbench.openTab({ kind: "artifact", title: res.data.artifact.title || "Artifact", slug: state.slug || "openaw", artifactId: res.data.artifact.id });
        }
      }).catch(function () {});
  }

  var SLASH_COMMANDS = [
    { cmd: "btw", desc: "Ask a quick side question without interrupting the main conversation.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><line x1="12" y1="8.5" x2="12" y2="14.5"/><line x1="9" y1="11.5" x2="15" y2="11.5"/></svg>' },
    { cmd: "goal", desc: "Run until the specified goal is completely finished.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/></svg>' },
    { cmd: "compact", desc: "Compact the conversation now (summarize history to free context).", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>' },
    { cmd: "schedule", desc: "Run an instruction or GitHub sync on a recurring schedule (Automations).", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>' },
    { cmd: "browser", desc: "Invoke a browser agent in Monitor 2 for web tasks.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 3.6 9A14 14 0 0 1 12 21a14 14 0 0 1-3.6-9A14 14 0 0 1 12 3z"/></svg>' },
    { cmd: "plan", desc: "Plan carefully before executing a task.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="12" y2="17"/></svg>' },
    { cmd: "grill-me", desc: "Interview me to align on a plan and design decisions.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' },
    { cmd: "teamwork", desc: "Invoke a team of agents to autonomously tackle large projects.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>' },
    { cmd: "artifact", desc: "Open Artifacts pane or save this conversation as an Artifact.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>' },
    { cmd: "import-docs", desc: "Import .md, .docx, .xlsx, .pdf or connect GitHub/Drive into Workspace Docs.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>' },
    { cmd: "sync-github", desc: "Pull README and docs/*.md from the connected GitHub repo into this workspace.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>' },
    { cmd: "mirror-github", desc: "Back up all Workspace Docs to the connected GitHub repository.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>' },
    { cmd: "terminal", desc: "Open the live awsh / awdk + awnix Terminal in Monitor 2.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>' },
    { cmd: "research", desc: "Run multi-source deep research with live citations.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' },
    { cmd: "build", desc: "Build and deploy an interactive web app live.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>' },
    { cmd: "connect", desc: "Connect your PC, awsh / awdk, MCP server, or external A2A agent.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>' },
    { cmd: "fork", desc: "Fork the current conversation into a new branch.", ic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M6 8.5v2a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-2M12 13.5v2"/></svg>' }
  ];
  var slashActiveIdx = 0;
  var mentionActiveIdx = 0;

  var DEFAULT_MENTION_AGENTS = [
    { handle: "aither", label: "Aither", desc: "General flagship assistant & coordinator", kind: "Agent" },
    { handle: "atlas", label: "Atlas", desc: "Systems, ops & infrastructure specialist", kind: "Agent" },
    { handle: "lyra", label: "Lyra", desc: "Deep research & citation verifier", kind: "Agent" },
    { handle: "vesta", label: "Vesta", desc: "Nonprofit grant & compliance specialist", kind: "Agent" },
    { handle: "demiurge", label: "Demiurge", desc: "Software architecture & code forge", kind: "Agent" },
    { handle: "iris", label: "Iris", desc: "Design, media & creative studio", kind: "Agent" },
    { handle: "aeon", label: "Aeon", desc: "Long-horizon planning & memory", kind: "Agent" },
    { handle: "hera", label: "Hera", desc: "Newsroom & communications brief", kind: "Agent" },
    { handle: "saga", label: "Saga", desc: "Interactive narrative & storytelling", kind: "Agent" },
    { handle: "vera", label: "Vera", desc: "API specs & verification", kind: "Agent" }
  ];

  function getMentionCandidates() {
    var seen = Object.create(null);
    var out = [];
    var push = function (handle, label, desc, kind) {
      var h = String(handle || "").trim().replace(/^@+/, "").toLowerCase();
      if (!h || seen[h]) return;
      seen[h] = true;
      out.push({ handle: h, label: String(label || h), desc: String(desc || ""), kind: String(kind || "Member") });
    };
    if (Array.isArray(state.wsMembers)) {
      state.wsMembers.forEach(function (m) {
        if (!m) return;
        var login = m.login || m.username || m.handle || "";
        if (!login) return;
        var nm = m.name || m.display_name || login;
        var role = m.role ? String(m.role) : "member";
        push(login, nm, role + " in w/" + (state.slug || "openaw"), "Member");
      });
    }
    try {
      if (window.OpenAWWorkforceStore && typeof window.OpenAWWorkforceStore.getPacks === "function") {
        var packs = window.OpenAWWorkforceStore.getPacks() || [];
        packs.forEach(function (p) {
          if (!p || !p.id) return;
          push(p.id, p.name || p.id, p.role || p.tagline || "Workforce agent", "Agent");
        });
      }
    } catch (_) {}
    DEFAULT_MENTION_AGENTS.forEach(function (a) {
      push(a.handle, a.label, a.desc, a.kind);
    });
    push("here", "here", "Notify active members in this workspace", "Broadcast");
    push("channel", "channel", "Notify everyone in this channel", "Broadcast");
    return out;
  }

  function findActiveMention(val, caretPos) {
    var s = String(val || "");
    var pos = (typeof caretPos === "number" && caretPos >= 0 && caretPos <= s.length) ? caretPos : s.length;
    var before = s.slice(0, pos);
    var m = /(^|\s)@([a-z0-9._-]*)$/i.exec(before);
    if (!m) return null;
    var atStart = pos - m[2].length - 1;
    return { start: atStart, end: pos, query: m[2].toLowerCase() };
  }

  function renderMentionPop(val, caretPos) {
    var pop = document.getElementById("oaw3MentionPop");
    if (!pop) return;
    var slashPop = document.getElementById("oaw3SlashPop");
    if (slashPop && !slashPop.hidden) { pop.hidden = true; return; }
    var tok = findActiveMention(val, caretPos);
    if (!tok) { pop.hidden = true; return; }
    var q = tok.query;
    var all = getMentionCandidates();
    var hits = all.filter(function (c) {
      if (!q) return true;
      return c.handle.indexOf(q) === 0 || c.handle.indexOf(q) !== -1 || c.label.toLowerCase().indexOf(q) !== -1 || c.desc.toLowerCase().indexOf(q) !== -1;
    }).slice(0, 12);
    if (!hits.length) { pop.hidden = true; return; }
    if (mentionActiveIdx >= hits.length) mentionActiveIdx = 0;
    pop.innerHTML = hits.map(function (c, i) {
      var av = c.kind === "Broadcast" ? "@" : c.label.slice(0, 2).toUpperCase();
      return '<button type="button" role="option" aria-selected="' + (i === mentionActiveIdx ? "true" : "false") + '" class="oaw3-mention-it' + (i === mentionActiveIdx ? ' on' : '') + '" data-3mentionpick="' + esc(c.handle) + '">' +
        '<span class="oaw3-mention-av" aria-hidden="true">' + esc(av) + '</span>' +
        '<span class="oaw3-mention-handle">@' + esc(c.handle) + '</span>' +
        '<span class="oaw3-mention-desc">' + esc(c.desc) + '</span>' +
        '<span class="oaw3-mention-tag">' + esc(c.kind) + '</span>' +
      '</button>';
    }).join("");
    pop.hidden = false;
  }

  function applyMentionPick(inp, handle) {
    if (!inp || !handle) return;
    var val = String(inp.value || "");
    var pos = typeof inp.selectionStart === "number" ? inp.selectionStart : val.length;
    var tok = findActiveMention(val, pos);
    var insert = "@" + String(handle).replace(/^@+/, "") + " ";
    if (tok) {
      inp.value = val.slice(0, tok.start) + insert + val.slice(tok.end);
      var nextPos = tok.start + insert.length;
      try { inp.setSelectionRange(nextPos, nextPos); } catch (_) {}
    } else {
      inp.value = val + (val && !/\s$/.test(val) ? " " : "") + insert;
    }
    var pop = document.getElementById("oaw3MentionPop");
    if (pop) pop.hidden = true;
    inp.focus();
  }

  function renderSlashPop(val) {
    var pop = document.getElementById("oaw3SlashPop");
    if (!pop) return;
    var s = String(val || "");
    if (!s.startsWith("/") || s.indexOf(" ") !== -1 || s.indexOf("\n") !== -1) {
      pop.hidden = true;
      return;
    }
    var q = s.slice(1).toLowerCase();
    var hits = SLASH_COMMANDS.filter(function (c) { return !q || c.cmd.indexOf(q) === 0 || c.desc.toLowerCase().indexOf(q) !== -1; });
    if (!hits.length) { pop.hidden = true; return; }
    if (slashActiveIdx >= hits.length) slashActiveIdx = 0;
    pop.innerHTML = hits.map(function (c, i) {
      return '<button type="button" class="oaw3-slash-it' + (i === slashActiveIdx ? ' on' : '') + '" data-3slashpick="' + c.cmd + '">' +
        '<span class="oaw3-slash-ic">' + c.ic + '</span>' +
        '<span class="oaw3-slash-cmd">' + esc(c.cmd) + '</span>' +
        '<span class="oaw3-slash-desc">' + esc(c.desc) + '</span>' +
      '</button>';
    }).join("");
    pop.hidden = false;
  }

  function executeSlashCommand(cmd, rest) {
    var pop = document.getElementById("oaw3SlashPop");
    if (pop) pop.hidden = true;
    var c = String(cmd || "").toLowerCase();
    var arg = String(rest || "").trim();
    if (c === "btw") {
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.askSideQuestion === "function") {
        window.OpenAWWorkbench.askSideQuestion(arg);
      }
      return true;
    }
    if (c === "terminal") {
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTerminal === "function") {
        window.OpenAWWorkbench.openTerminal();
      }
      return true;
    }
    if (c === "browser") {
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
        window.OpenAWWorkbench.openTab({ kind: "browser", title: "Browser" });
      }
      return true;
    }
    if (c === "connect") {
      openConnectModal("");
      return true;
    }
    if (c === "fork") {
      if (state.chat.length) {
        var lastBtn = document.querySelector("[data-3fork]");
        if (lastBtn) lastBtn.click();
      }
      return true;
    }
    if (c === "swarm" || c === "research" || c === "build") {
      state.mode = c;
      draw();
      if (arg) submitQuestion(arg);
      return true;
    }
    if (c === "plan") {
      if (arg) submitQuestion("Create a clear step-by-step plan before executing: " + arg);
      return true;
    }
    if (c === "goal") {
      state.mode = "agent";
      draw();
      if (arg) submitQuestion("Autonomous goal (execute thoroughly until verified complete): " + arg);
      return true;
    }
    if (c === "grill-me") {
      submitQuestion("Interview me with focused multiple-choice questions to align on a plan before building" + (arg ? (": " + arg) : "."));
      return true;
    }
    if (c === "teamwork") {
      state.mode = "swarm";
      draw();
      if (arg) submitQuestion(arg);
      return true;
    }
    if (c === "compact") {
      if (state.chat.length > 2) {
        submitQuestion("Summarize our conversation so far into a compact, actionable handoff checkpoint with key decisions, current state, and next steps.");
      }
      return true;
    }
    if (c === "schedule") {
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
        window.OpenAWWorkbench.openTab({ kind: "automations", title: "Automations", slug: state.slug || "openaw", prefillPrompt: arg });
      }
      return true;
    }
    if (c === "artifact") {
      if (arg || state.chat.length) {
        saveConversationAsArtifact(arg);
      } else if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
        window.OpenAWWorkbench.openTab({ kind: "artifact", title: "Artifacts", slug: state.slug || "openaw" });
      }
      return true;
    }
    if (c === "import-docs") {
      if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
        window.OpenAWWorkbench.openTab({ kind: "docs", title: "Docs · w/" + (state.slug || "openaw"), slug: state.slug || "openaw", openSources: true });
      }
      return true;
    }
    if (c === "sync-github") {
      var syncSlug = state.slug || "openaw";
      state.chat.push({ me: "/sync-github" + (arg ? (" " + arg) : "") });
      draw();
      fetch("/api/projects/" + encodeURIComponent(syncSlug) + "/docs/sync-github", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", Accept: "application/json" },
        body: JSON.stringify(arg ? { repo: arg } : {})
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, data: j }; }); })
        .then(function (res) {
          if (res.ok) {
            state.chat.push({ text: "Synced **" + Number((res.data && res.data.docs_synced) || 0) + " doc(s)** from `" + ((res.data && res.data.repo) || "GitHub") + "` into **w/" + syncSlug + "**." });
          } else {
            state.chat.push({ text: "GitHub sync failed: " + ((res.data && res.data.error && res.data.error.message) || "Link a GitHub repo in Docs → Data Sources first.") });
          }
          draw();
        }).catch(function () {
          state.chat.push({ text: "Network error syncing GitHub docs." });
          draw();
        });
      return true;
    }
    if (c === "mirror-github") {
      var mirSlug = state.slug || "openaw";
      state.chat.push({ me: "/mirror-github" + (arg ? (" " + arg) : "") });
      draw();
      fetch("/api/projects/" + encodeURIComponent(mirSlug) + "/docs/mirror-github", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", Accept: "application/json" },
        body: JSON.stringify(arg ? { repo: arg } : {})
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, data: j }; }); })
        .then(function (res) {
          if (res.ok) {
            state.chat.push({ text: "Mirrored **" + Number((res.data && res.data.mirrored_count) || 0) + " doc(s)** to `" + ((res.data && res.data.repo) || "GitHub") + "` (" + Number((res.data && res.data.failed_count) || 0) + " failed)." });
          } else {
            state.chat.push({ text: "GitHub mirror failed: " + ((res.data && res.data.error && res.data.error.message) || "Configure a GitHub repo mirror & token in Docs → Data Sources first.") });
          }
          draw();
        }).catch(function () {
          state.chat.push({ text: "Network error mirroring docs to GitHub." });
          draw();
        });
      return true;
    }
    return false;
  }

  function bindContainer(el) {
    if (el._oaw3Bound) return;
    el._oaw3Bound = true;
    bindGlobalHandlers(document.getElementById("oaw3GlobalDock"));

    el.addEventListener("keydown", function (e) {
      if (e.target && e.target.id === "oaw3Q") {
        var mpop = document.getElementById("oaw3MentionPop");
        if (mpop && !mpop.hidden) {
          var mitems = mpop.querySelectorAll("[data-3mentionpick]");
          if (e.key === "ArrowDown" && mitems.length) {
            e.preventDefault();
            mentionActiveIdx = (mentionActiveIdx + 1) % mitems.length;
            renderMentionPop(e.target.value, e.target.selectionStart);
            return;
          }
          if (e.key === "ArrowUp" && mitems.length) {
            e.preventDefault();
            mentionActiveIdx = (mentionActiveIdx - 1 + mitems.length) % mitems.length;
            renderMentionPop(e.target.value, e.target.selectionStart);
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            mpop.hidden = true;
            return;
          }
          if ((e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) && mitems[mentionActiveIdx]) {
            e.preventDefault();
            applyMentionPick(e.target, mitems[mentionActiveIdx].getAttribute("data-3mentionpick"));
            return;
          }
        }
        var pop = document.getElementById("oaw3SlashPop");
        if (pop && !pop.hidden) {
          var items = pop.querySelectorAll("[data-3slashpick]");
          if (e.key === "ArrowDown" && items.length) {
            e.preventDefault();
            slashActiveIdx = (slashActiveIdx + 1) % items.length;
            renderSlashPop(e.target.value);
            return;
          }
          if (e.key === "ArrowUp" && items.length) {
            e.preventDefault();
            slashActiveIdx = (slashActiveIdx - 1 + items.length) % items.length;
            renderSlashPop(e.target.value);
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            pop.hidden = true;
            return;
          }
          if ((e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) && items[slashActiveIdx]) {
            e.preventDefault();
            var picked = items[slashActiveIdx].getAttribute("data-3slashpick");
            if (picked === "terminal" || picked === "browser" || picked === "connect" || picked === "fork") {
              e.target.value = "";
              executeSlashCommand(picked, "");
            } else {
              e.target.value = "/" + picked + " ";
              pop.hidden = true;
              e.target.focus();
            }
            return;
          }
        }
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          var form = e.target.closest("#oaw3Form");
          if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
        }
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
        syncComposerHeight(inp);
        renderSlashPop("");
        renderMentionPop("", 0);
        var sm = q.match(/^\/([a-z-]+)(?:\s+([\s\S]*))?$/i);
        if (sm && executeSlashCommand(sm[1], sm[2] || "")) return;
        submitQuestion(q);
      }
    });

    el.addEventListener("change", function (e) {
      var t = e.target;
      if (t && t.hasAttribute("data-3agspacesel")) {
        state.agentCreator.draft.space_slug = sanitizeAgentSpaceLocal(t.value || "");
        persistAgentCreatorDraft();
        draw();
        return;
      }
      if (t.id === "oaw3FileIn" && t.files && t.files.length) {
        var isTextLike = function (f) {
          var mt = String((f && f.type) || "").toLowerCase();
          if (mt.indexOf("text/") === 0 || mt === "application/json" || mt === "application/xml" || mt === "application/javascript") return true;
          return /\.(txt|md|markdown|json|csv|tsv|js|mjs|cjs|ts|tsx|jsx|py|html|htm|css|scss|yaml|yml|toml|ini|env|log|sql|sh|bash|rs|go|java|c|cpp|h|hpp|rb|php|xml)$/i.test(String((f && f.name) || ""));
        };
        var pickedAskFiles = Array.prototype.slice.call(t.files, 0, 4);
        t.value = "";
        pickedAskFiles.forEach(function (file) {
          if (file.size > 10 * 1024 * 1024) {
            state.wsFileNotice = file.name + " exceeds 10 MB limit.";
            draw();
            return;
          }
          if (isTextLike(file) && file.size <= 512 * 1024) {
            var fr = new FileReader();
            fr.onload = function () {
              state.attachments.push({ name: file.name, byte_size: file.size, scope: "private", content: String(fr.result || "").slice(0, 48000) });
              draw();
            };
            fr.readAsText(file);
            return;
          }
          // Stage binary files locally in memory — NEVER upload to any shared workspace before Send.
          // On Send, signed-in users' staged files upload strictly to identity-private /api/me/files.
          state.attachments.push({
            name: file.name,
            byte_size: file.size,
            content_type: file.type || "application/octet-stream",
            scope: "private",
            pendingFile: file,
            content: "[Staged private file: " + file.name + " (" + (file.type || "binary") + ", " + file.size + " bytes)]"
          });
          draw();
        });
      } else if (t.id === "oaw3WsFileIn" && t.files && t.files.length) {
        handleWorkspaceFilesUploadInput(t);
      } else if (t.id === "oaw3ChatPersona") {
        state.chatPersona = t.value || "aither";
        try { localStorage.setItem("openaw.chat_persona", state.chatPersona); } catch (_) {}
      } else if (t.id === "oaw3ChatModel") {
        state.chatModel = t.value || "aither-auto";
        try { localStorage.setItem("openaw.chat_model", state.chatModel); } catch (_) {}
      } else if (t.id === "oaw3Compute") {
        state.compute = t.value === "local" ? "local" : ((t.value === "browser-linux" || t.value === "linux-wasm") ? "browser-linux" : "cloud");
        try { localStorage.setItem("openaw.compute", state.compute); } catch (_) {}
        if (state.compute === "local") {
          probeConnectedLocalNode().then(draw);
        } else if (state.compute === "browser-linux") {
          ensureLinuxKernelBooted(false);
          draw();
        } else {
          draw();
        }
      } else if (t.hasAttribute("data-3file")) {
        state.filePerms[t.getAttribute("data-3file")] = Boolean(t.checked);
        draw();
      }
    });

    el.addEventListener("input", function (e) {
      if (e.target && e.target.id === "oaw3WsFilter") {
        state.wsFilterQ = e.target.value || "";
        var fPos = e.target.selectionStart;
        draw();
        var wf2 = document.getElementById("oaw3WsFilter");
        if (wf2) { wf2.focus(); try { wf2.setSelectionRange(fPos, fPos); } catch (_) {} }
        return;
      }
      if (e.target && e.target.id === "oaw3Q") {
        state.prefillQ = "";
        syncComposerHeight(e.target);
        slashActiveIdx = 0;
        renderSlashPop(e.target.value);
        mentionActiveIdx = 0;
        renderMentionPop(e.target.value, e.target.selectionStart);
      } else if (e.target && e.target.id === "oaw3HistSearch") {
        state.historySearch = e.target.value || "";
        draw();
        var sInp = document.getElementById("oaw3HistSearch");
        if (sInp) { sInp.focus(); sInp.setSelectionRange(sInp.value.length, sInp.value.length); }
      }
    });

    el.addEventListener("paste", function (e) {
      if (e.target && e.target.id === "oaw3Q") {
        var targetEl = e.target;
        var raf = window.requestAnimationFrame || function (fn) { setTimeout(fn, 0); };
        raf(function () { syncComposerHeight(targetEl); });
      }
    });

    if (!window._oaw3FairiesLinkBound) {
      window._oaw3FairiesLinkBound = true;
      document.addEventListener("click", function (ev) {
        var a = ev && ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
        var rawHref = a ? a.getAttribute("href") : "";
        if (a && rawHref) {
          var nextHref = buildFairiesExternalUrl(rawHref);
          if (nextHref !== rawHref) a.setAttribute("href", nextHref);
        }
      }, true);
    }

    el.addEventListener("click", function (ev) {
      var mb = ev.target && ev.target.closest ? ev.target.closest("[data-3mentionpick]") : null;
      if (mb) {
        ev.preventDefault();
        ev.stopPropagation();
        applyMentionPick(document.getElementById("oaw3Q"), mb.getAttribute("data-3mentionpick"));
        return;
      }
      var sb = ev.target && ev.target.closest ? ev.target.closest("[data-3slashpick]") : null;
      if (sb) {
        ev.preventDefault();
        ev.stopPropagation();
        var picked = sb.getAttribute("data-3slashpick");
        var inp = document.getElementById("oaw3Q");
        if (picked === "terminal" || picked === "browser" || picked === "connect" || picked === "fork") {
          if (inp) inp.value = "";
          executeSlashCommand(picked, "");
        } else if (inp) {
          inp.value = "/" + picked + " ";
          renderSlashPop("");
          inp.focus();
        }
        return;
      }
      handleActionClick(ev);
    });
  }

  function syncGlobalDock(ctx) {
    if (ctx && typeof ctx === "object") {
      state.ctx = Object.assign({}, state.ctx || {}, ctx);
      var nextSlug = String(ctx.slug || state.slug || "openaw").toLowerCase();
      state.slug = nextSlug;
      if (ctx.wsName) state.wsName = ctx.wsName;
      if (ctx.wsTag) state.wsTag = ctx.wsTag;
      if (ctx.signedIn) {
        state.serverQuotaAuthKey = "in";
      } else if (state.serverQuotaAuthKey !== "out") {
        state.serverQuotaLoaded = false;
        state.serverQuotaRemaining = null;
        fetchServerQuota();
      }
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
    if (ctx && ctx.signedIn) {
      state.serverQuotaAuthKey = "in";
    } else {
      if (state.serverQuotaAuthKey === "in") {
        state.serverQuotaLoaded = false;
        state.serverQuotaRemaining = null;
      }
      fetchServerQuota();
    }
    bindContainer(container);
    loadChatThreads();
    draw();
    syncGlobalAskBar();
    if (pendingGlobalQ) {
      var pq = pendingGlobalQ;
      pendingGlobalQ = null;
      setTimeout(function () { submitQuestion(pq); }, 20);
    }
    if (pendingCreateAgentOpts) {
      var pca = pendingCreateAgentOpts;
      pendingCreateAgentOpts = null;
      setTimeout(function () { startAgentCreator(pca); }, 20);
    } else {
      try {
        var qsAg = new URLSearchParams(window.location.search || "");
        if (qsAg.get("create-agent") === "1" || qsAg.get("action") === "create-agent") {
          var agFrom = sanitizeAgentSpaceLocal(qsAg.get("from") || qsAg.get("space") || "");
          var agTpl = String(qsAg.get("template") || "").trim();
          qsAg.delete("create-agent");
          qsAg.delete("action");
          qsAg.delete("template");
          var nextSearch = qsAg.toString();
          try { history.replaceState(null, "", window.location.pathname + (nextSearch ? ("?" + nextSearch) : "") + window.location.hash); } catch (_) {}
          setTimeout(function () { startAgentCreator({ spaceSlug: agFrom, templateId: agTpl }); }, 20);
        } else if (ctx && ctx.signedIn) {
          loadAgentCreatorDraft();
          if (state.agentCreator.draft && state.agentCreator.draft.autoSaveAfterLogin) {
            state.agentCreator.draft.autoSaveAfterLogin = false;
            persistAgentCreatorDraft();
            setTimeout(function () {
              state.agentCreator.active = true;
              state.agentCreator.step = "ready";
              pushOrRefreshAgentBuilderCard("Welcome back — saving **" + state.agentCreator.draft.name + "** to your openAW account.", true);
              ensureAgentCreatorCatalog();
              saveAgentBuilderToAccount();
            }, 40);
          }
        }
      } catch (_) {}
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
        '<input id="oaw3GQ" type="search" aria-label="Ask anything from any page" placeholder="Ask anything or search…">' +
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
    var isWorkspaceOrSocial = document.body.classList.contains("oaw-view-workspace") || document.body.classList.contains("oaw-view-messenger") || document.body.classList.contains("oaw-view-feed");
    var show = !isEmbed && !hasInlineAsk && !signinOpen && !isWorkspaceOrSocial && !(state.wide && state.rightOpen);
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
        ? "Give your agent an autonomous task…"
        : "Ask anything or search…";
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

  function openInstallModal(initialLadder, initialPlat) {
    ensureStyles();
    var prev = document.getElementById("oaw3InstallModal");
    if (prev) prev.remove();

    var activeLadder = (initialLadder === "homeos" || initialLadder === "aitheros" || initialLadder === "uprizeos" || initialLadder === "fairies")
      ? initialLadder
      : (deepLinkOsTier || "aitheros");
    var ua = String((typeof navigator !== "undefined" && navigator.userAgent) || "").toLowerCase();
    var detectedPlat = ua.indexOf("android") !== -1 ? "android" : ua.indexOf("mac") !== -1 ? "macos" : ua.indexOf("linux") !== -1 ? "linux" : "windows";
    var activePlat = (initialPlat === "windows" || initialPlat === "linux" || initialPlat === "macos" || initialPlat === "android") ? initialPlat : detectedPlat;

    var LADDERS = {
      homeos: {
        name: "HomeOS",
        badge: "Jan 1 Beta Release",
        desc: "Personal & Family sovereign AI workspace — private by default, free & open-source.",
        deepLink: "/?os=homeos"
      },
      aitheros: {
        name: "AitherOS",
        badge: "Available Now · Dev",
        desc: "Clean, fast Developer & Platform OS with awdk, awsh harnesses, awnix Linux, and zero particle bloat.",
        deepLink: "/?os=aitheros"
      },
      uprizeos: {
        name: "UprizeOS",
        badge: "Business & Enterprise",
        desc: "10-Headed OccupySaaS Hydra suite, Autonomous Ops Autopilot, 4 Sovereign Roles & Server Manager.",
        deepLink: "/?os=uprizeos"
      },
      fairies: {
        name: "FAIRIES",
        badge: "Tier 4 Spatial OS",
        desc: "Tier 4 Spatial OS — 1M WebGL particles, Planet Earth & GPU Supercomputer (a30.sh).",
        deepLink: "/?os=fairies"
      }
    };

    var PLATFORMS = {
      windows: {
        label: "Windows",
        note: "Install awnix WSL2 distro + local AitherOS desktop companion or awdk CLI:",
        cmds: [
          { label: "awnix (WSL2 Distro + Desktop)", cmd: "irm goodbyewindows.sh | iex" },
          { label: "awdk CLI (Python Agent Harness)", cmd: "pip install awdk && adk onboard --quick" }
        ],
        links: [
          { label: "Start Guide", href: "/start" },
          { label: "OpenCopilot Setup", href: "/copilot" }
        ]
      },
      linux: {
        label: "Linux",
        note: "Install awdk CLI + awnix OS images or desktop AppImage/deb bundles:",
        cmds: [
          { label: "awdk CLI + Local Agent Onboarding", cmd: "pip install awdk && adk onboard --quick" }
        ],
        links: [
          { label: "Start Guide", href: "/start" },
          { label: "Self-Host Guide", href: "/enterprise" }
        ]
      },
      macos: {
        label: "macOS",
        note: "Install awdk CLI on macOS (Apple Silicon / Intel) + Desktop Companion:",
        cmds: [
          { label: "awdk CLI + Local Agent Onboarding", cmd: "pip install awdk && adk onboard --quick" }
        ],
        links: [
          { label: "Start Guide", href: "/start" },
          { label: "OpenCopilot Setup", href: "/copilot" }
        ]
      },
      android: {
        label: "Android",
        note: "Install the native Aither Android APK & Wear companion paired with your desktop:",
        cmds: [
          { label: "Pair from Desktop CLI", cmd: "pip install awdk && adk onboard --quick" }
        ],
        links: [
          { label: "Start Guide", href: "/start" },
          { label: "Mesh Device Sharing", href: "/mesh" }
        ]
      }
    };

    var bd = document.createElement("div");
    bd.id = "oaw3InstallModal";
    bd.className = "oaw3-inst-bd";
    bd.setAttribute("role", "dialog");
    bd.setAttribute("aria-modal", "true");
    bd.setAttribute("aria-label", "Install AitherOS on your PC");

    function renderModal() {
      var lad = LADDERS[activeLadder] || LADDERS.aitheros;
      var pl = PLATFORMS[activePlat] || PLATFORMS.windows;
      bd.innerHTML =
        '<div class="oaw3-inst-dlg">' +
          '<div class="oaw3-inst-hd">' +
            '<div>' +
              '<h2>Install AitherOS / Connect Your PC</h2>' +
              '<p class="oaw3-inst-sub">Run locally on your own GPU/CPU or sync across devices — zero vendor lock-in.</p>' +
            '</div>' +
            '<button type="button" class="oaw3-inst-x" data-instclose="1" aria-label="Close install dialog">✕</button>' +
          '</div>' +
          '<div class="oaw3-inst-tabs" role="tablist" aria-label="Release Ladder">' +
            ["homeos", "aitheros", "uprizeos", "fairies"].map(function (k) {
              var item = LADDERS[k];
              return '<button type="button" class="oaw3-inst-tab' + (activeLadder === k ? " on" : "") + '" data-instlad="' + k + '">' +
                '<b>' + esc(item.name) + '</b>' +
                '<span>' + esc(item.badge) + '</span>' +
                '<small>' + esc(item.desc) + '</small>' +
              '</button>';
            }).join("") +
          '</div>' +
          '<div class="oaw3-inst-plats" role="tablist" aria-label="Platform">' +
            ["windows", "linux", "macos", "android"].map(function (pk) {
              return '<button type="button" class="oaw3-inst-plat' + (activePlat === pk ? " on" : "") + '" data-instplat="' + pk + '">' + esc(PLATFORMS[pk].label) + '</button>';
            }).join("") +
          '</div>' +
          '<div class="oaw3-inst-card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:13px;color:#E4E8F0">' + esc(lad.name) + ' · ' + esc(pl.label) + '</b>' +
              '<a class="oaw3-btn" style="padding:4px 9px;font-size:11.5px;text-decoration:none" href="' + esc(lad.deepLink) + '">Launch ' + esc(lad.name) + ' in Browser →</a>' +
            '</div>' +
            '<p style="margin:0;font-size:12px;color:#93A4B5">' + esc(pl.note) + '</p>' +
            pl.cmds.map(function (c, ci) {
              return '<div>' +
                '<div style="font-size:11px;color:#93A4B5;margin-bottom:4px">' + esc(c.label) + '</div>' +
                '<div class="oaw3-inst-cmd"><code>' + esc(c.cmd) + '</code><button type="button" class="oaw3-btn pri" data-instcopy="' + ci + '">Copy</button></div>' +
              '</div>';
            }).join("") +
            '<div class="oaw3-inst-links">' +
              pl.links.map(function (lk) {
                return '<a href="' + esc(lk.href) + '">' + esc(lk.label) + '</a>';
              }).join("") +
            '</div>' +
          '</div>' +
          '<div class="oaw3-inst-ft">' +
            '<span>Run 100% locally on your own hardware or keep working right here in openAW.</span>' +
            '<div class="oaw3-inst-ft-acts">' +
              '<a class="oaw3-btn" style="text-decoration:none" href="/docs/agents">Agent Docs</a>' +
              '<a class="oaw3-btn" style="text-decoration:none" href="/linux">Try awnix in Browser</a>' +
              '<button type="button" class="oaw3-btn pri" data-instcreateagent="1">Create Your Agent</button>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    function closeModal() {
      document.removeEventListener("keydown", onEsc);
      bd.remove();
    }
    function onEsc(e) {
      if (e.key === "Escape") closeModal();
    }
    document.addEventListener("keydown", onEsc);

    bd.addEventListener("click", function (ev) {
      if (ev.target === bd || ev.target.closest("[data-instclose]")) {
        closeModal();
        return;
      }
      if (ev.target.closest("[data-instcreateagent]")) {
        closeModal();
        startAgentCreator({});
        return;
      }
      var ladBtn = ev.target.closest("[data-instlad]");
      if (ladBtn) {
        activeLadder = ladBtn.getAttribute("data-instlad") || "aitheros";
        renderModal();
        return;
      }
      var platBtn = ev.target.closest("[data-instplat]");
      if (platBtn) {
        activePlat = platBtn.getAttribute("data-instplat") || "windows";
        renderModal();
        return;
      }
      var copyBtn = ev.target.closest("[data-instcopy]");
      if (copyBtn) {
        var idx = parseInt(copyBtn.getAttribute("data-instcopy") || "0", 10);
        var pl = PLATFORMS[activePlat] || PLATFORMS.windows;
        var cmdObj = pl.cmds[idx];
        if (cmdObj && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmdObj.cmd).then(function () {
            copyBtn.textContent = "Copied";
            setTimeout(function () { copyBtn.textContent = "Copy"; }, 1200);
          }).catch(function () {});
        }
      }
    });

    renderModal();
    document.body.appendChild(bd);
  }

  // ── World Model Online Demand & Conversion Signal Emitter ───────────────
  // Sends strictly anonymized enum transitions (zero PII, zero raw text) to
  // POST /api/wm/event so AitherWorldModel (:8197) learns what users need & convert on.
  var wmState = {
    stage: "landing",
    depth: 0,
    hadUtility: false,
    sentBounce: false,
    lastAt: 0
  };
  function wmViewport() {
    var w = window.innerWidth || 1280;
    return w <= 640 ? "mobile" : (w <= 1080 ? "tablet" : "desktop");
  }
  function emitWmEvent(action, extra) {
    try {
      var now = Date.now();
      if (action !== "bounce_after_answer" && now - wmState.lastAt < 250) return;
      wmState.lastAt = now;
      var payload = Object.assign({
        action: action,
        mode: (state && state.mode) || "ask",
        viewport: wmViewport(),
        prev_stage: wmState.stage,
        depth: wmState.depth,
        outcome: "ok"
      }, extra || {});
      if (action === "copy_answer" || action === "open_source" || action === "open_workspace" || action === "click_create_agent" || action === "open_signin_modal") {
        wmState.hadUtility = true;
        wmState.stage = "engaged";
      } else if (action.indexOf("chip_") === 0) {
        wmState.depth = Math.max(1, wmState.depth + 1);
        wmState.stage = "searched";
      }
      var bodyStr = JSON.stringify(payload);
      if (action === "bounce_after_answer" && navigator.sendBeacon) {
        navigator.sendBeacon("/api/wm/event", new Blob([bodyStr], { type: "application/json" }));
        return;
      }
      fetch("/api/wm/event", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bodyStr,
        keepalive: true,
        credentials: "same-origin"
      }).catch(function () {});
    } catch (_) {}
  }
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var chipPortal = t.closest(".oaw3-chip-portal, [data-3createagent], [data-act='createagent'], a[href='/create-agent'], a[href^='/?create-agent=']");
    if (chipPortal) { emitWmEvent("click_create_agent", { intent: "agent_create" }); return; }
    var chip = t.closest(".oaw3-chip");
    if (chip) {
      var tabAttr = chip.getAttribute("data-3tab") || "";
      var sayAttr = chip.getAttribute("data-3say") || "";
      if (chip.hasAttribute("data-3build")) emitWmEvent("chip_build_app", { intent: "build_app" });
      else if (tabAttr === "Linux OS") emitWmEvent("chip_awnix", { intent: "linux_local" });
      else if (tabAttr === "Apps") emitWmEvent("chip_find_app", { intent: "general" });
      else if (/research/i.test(sayAttr)) emitWmEvent("chip_research", { intent: "research" });
      else emitWmEvent("chip_draft_post", { intent: "general" });
      return;
    }
    if (t.closest("[data-3copymsg], [data-3copycode]")) { emitWmEvent("copy_answer"); return; }
    if (t.closest(".oaw3-src")) { emitWmEvent("open_source"); return; }
    if (t.closest(".oaw3-reopen, [data-3openpanel]")) { emitWmEvent("open_workspace"); return; }
    var modeBtn = t.closest("[data-3mode]");
    if (modeBtn) { emitWmEvent("switch_mode", { mode: modeBtn.getAttribute("data-3mode") || "ask" }); return; }
    if (t.closest("[data-act='signin'], [data-act='signup']")) { emitWmEvent("open_signin_modal", { intent: "pricing" }); return; }
  }, true);
  window.addEventListener("pagehide", function () {
    if (!wmState.sentBounce && wmState.depth > 0 && !wmState.hadUtility) {
      wmState.sentBounce = true;
      emitWmEvent("bounce_after_answer", { outcome: "ok" });
    }
  });

  function openSaveToHomeModal(msgIdx) {
    ensureStyles();
    var msgObj = state.chat[msgIdx];
    if (!msgObj || !msgObj.text) return;
    var ctx = state.ctx || {};
    if (!ctx.signedIn) {
      var sBtn = document.querySelector('[data-act="signup"], [data-act="signin"]');
      if (sBtn) sBtn.click();
      return;
    }
    var prevQ = "";
    for (var qi = msgIdx - 1; qi >= 0; qi--) {
      if (state.chat[qi] && state.chat[qi].me) { prevQ = String(state.chat[qi].me).trim(); break; }
    }
    var defaultTitle = (prevQ || String(msgObj.text).split("\n")[0] || "Saved Answer").replace(/^#+\s*/, "").slice(0, 110);
    var cleanSrcs = sanitizeSourcesForStorage(msgObj.sources || []);
    var allWs = Array.isArray(ctx.workspaces) ? ctx.workspaces.slice() : [];
    var isHomeWs = function (w) {
      if (!w) return false;
      var gk = String(w.group_kind || "").toLowerCase();
      return gk === "family" || gk === "home" || w.entity_prefix === "h" || String(w.tag || "").indexOf("h/") === 0;
    };
    allWs.sort(function (a, b) {
      var ah = isHomeWs(a) ? 0 : (a && a.visibility === "private" ? 1 : 2);
      var bh = isHomeWs(b) ? 0 : (b && b.visibility === "private" ? 1 : 2);
      if (ah !== bh) return ah - bh;
      return String((a && a.name) || "").localeCompare(String((b && b.name) || ""));
    });
    var existing = document.getElementById("oaw3SaveHomeBd");
    if (existing) existing.remove();
    var bd = document.createElement("div");
    bd.id = "oaw3SaveHomeBd";
    bd.className = "oaw3-sh-bd";
    bd.setAttribute("role", "dialog");
    bd.setAttribute("aria-modal", "true");
    bd.setAttribute("aria-label", "Save answer to Home");
    var mState = {
      kind: "page",
      slug: (allWs[0] && allWs[0].slug) || state.slug || "openaw",
      title: defaultTitle,
      dueDate: "",
      assignee: "",
      saving: false,
      err: "",
      saved: null
    };
    var onShKey = function (ev) { if (ev.key === "Escape") closeModal(); };
    var closeModal = function () {
      document.removeEventListener("keydown", onShKey);
      if (bd.parentNode) bd.parentNode.removeChild(bd);
    };
    document.addEventListener("keydown", onShKey);
    var renderModal = function () {
      var optsHtml = allWs.length
        ? allWs.map(function (w) {
            var sl = String(w.slug || "").toLowerCase();
            var prefix = isHomeWs(w) ? "[Home] " : (w.visibility === "private" ? "[Private] " : "");
            return '<option value="' + esc(sl) + '"' + (mState.slug === sl ? ' selected' : '') + '>' + esc(prefix + (w.name || sl) + " (" + (isHomeWs(w) ? "h/" : "w/") + sl + ")") + '</option>';
          }).join("")
        : '<option value="' + esc(mState.slug) + '">' + esc(mState.slug) + '</option>';
      var selWs = allWs.find(function (w) { return String(w.slug || "").toLowerCase() === mState.slug; });
      var selName = (selWs && selWs.name) || mState.slug;
      bd.innerHTML =
        '<div class="oaw3-sh-card">' +
          '<div class="oaw3-sh-hd"><h3>Save to Home</h3><button type="button" class="oaw3-ib" data-shact="close" aria-label="Close">✕</button></div>' +
          (mState.saved
            ? '<div style="padding:10px 12px;border-radius:10px;border:1px solid var(--accent-line,var(--accent));background:var(--accent-soft);font-size:13px">' +
                '<b>Saved to ' + esc(selName) + '!</b> ' +
                (mState.saved.kind === "task" ? 'Added to Tasks' : 'Saved as a shared Page') +
                (cleanSrcs.length ? (' with ' + cleanSrcs.length + ' cited ' + (cleanSrcs.length === 1 ? 'source' : 'sources') + '.') : '.') +
              '</div>' +
              '<div class="oaw3-sh-foot">' +
                '<button type="button" class="oaw3-btn" data-shact="close">Done</button>' +
                '<button type="button" class="oaw3-btn pri" data-shact="openhome">Open in ' + esc(selName) + ' →</button>' +
              '</div>'
            : '<div class="oaw3-sh-seg" role="tablist">' +
                '<button type="button" class="' + (mState.kind === "page" ? "on" : "") + '" data-shact="kind" data-k="page">≡ Save as Page</button>' +
                '<button type="button" class="' + (mState.kind === "task" ? "on" : "") + '" data-shact="kind" data-k="task">☑ Save as Task</button>' +
              '</div>' +
              '<label class="oaw3-sh-fld"><span>Destination Home or Space</span><select id="oaw3ShSlug">' + optsHtml + '</select></label>' +
              '<label class="oaw3-sh-fld"><span>Title</span><input type="text" id="oaw3ShTitle" value="' + esc(mState.title) + '" maxlength="160" placeholder="Title…"></label>' +
              (mState.kind === "task"
                ? '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
                    '<label class="oaw3-sh-fld"><span>Due date (optional)</span><input type="date" id="oaw3ShDue" value="' + esc(mState.dueDate) + '"></label>' +
                    '<label class="oaw3-sh-fld"><span>Assign to @login (optional)</span><input type="text" id="oaw3ShAssign" value="' + esc(mState.assignee) + '" placeholder="@member"></label>' +
                  '</div>'
                : '') +
              '<div style="font-size:12px;color:var(--muted)">' +
                (cleanSrcs.length ? ('✓ Includes ' + cleanSrcs.length + ' cited ' + (cleanSrcs.length === 1 ? 'source' : 'sources') + ' with clickable links.') : 'Saves the full answer text cleanly.') +
              '</div>' +
              (mState.err ? '<div style="padding:8px 10px;border-radius:8px;border:1px solid var(--err,var(--danger));background:var(--surface-2);color:var(--err,var(--danger));font-size:12px">' + esc(mState.err) + '</div>' : '') +
              '<div class="oaw3-sh-foot">' +
                '<button type="button" class="oaw3-btn" data-shact="close">Cancel</button>' +
                '<button type="button" class="oaw3-btn pri" data-shact="save"' + (mState.saving ? ' disabled' : '') + '>' + (mState.saving ? 'Saving…' : (mState.kind === "task" ? 'Save as Task' : 'Save Page')) + '</button>' +
              '</div>') +
        '</div>';
    };
    bd.addEventListener("click", function (ev) {
      if (ev.target === bd) { closeModal(); return; }
      var b = ev.target.closest("[data-shact]");
      if (!b) return;
      var a = b.getAttribute("data-shact");
      if (a === "close") { closeModal(); return; }
      if (a === "kind") {
        var tIn = bd.querySelector("#oaw3ShTitle");
        if (tIn) mState.title = tIn.value;
        var sIn = bd.querySelector("#oaw3ShSlug");
        if (sIn) mState.slug = sIn.value;
        mState.kind = b.getAttribute("data-k") === "task" ? "task" : "page";
        mState.err = "";
        renderModal();
        return;
      }
      if (a === "openhome") {
        var targetSlug = mState.slug;
        var savedKind = mState.saved && mState.saved.kind;
        var targetWs = allWs.find(function (w) { return String(w.slug || "").toLowerCase() === targetSlug; });
        var targetName = (targetWs && targetWs.name) || targetSlug;
        closeModal();
        if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
          window.OpenAWWorkbench.openTab({
            kind: savedKind === "task" ? "tasks" : "docs",
            title: targetName + " · " + (savedKind === "task" ? "Tasks" : "Pages"),
            slug: targetSlug,
            isHome: isHomeWs(targetWs)
          });
        }
        return;
      }
      if (a === "save" && !mState.saving) {
        var slEl = bd.querySelector("#oaw3ShSlug");
        var tiEl = bd.querySelector("#oaw3ShTitle");
        var duEl = bd.querySelector("#oaw3ShDue");
        var asEl = bd.querySelector("#oaw3ShAssign");
        if (slEl) mState.slug = String(slEl.value || "").trim().toLowerCase();
        if (tiEl) mState.title = String(tiEl.value || "").trim();
        if (duEl) mState.dueDate = String(duEl.value || "").trim();
        if (asEl) mState.assignee = String(asEl.value || "").trim().replace(/^@+/, "");
        if (!mState.title) { mState.err = "Please enter a title."; renderModal(); return; }
        mState.saving = true;
        mState.err = "";
        renderModal();
        var srcMd = cleanSrcs.length
          ? ("\n\n## Sources\n" + cleanSrcs.map(function (s, i) { return (i + 1) + ". [" + (s.title || s.url) + "](" + s.url + ")" + (s.domain ? (" — " + s.domain) : ""); }).join("\n"))
          : "";
        var mdBody = (prevQ ? ("**Question:** " + prevQ + "\n\n") : "") + String(msgObj.text || "").trim() + srcMd;
        var ep = mState.kind === "task"
          ? ("/api/projects/" + encodeURIComponent(mState.slug) + "/tasks")
          : ("/api/projects/" + encodeURIComponent(mState.slug) + "/docs");
        var body = mState.kind === "task"
          ? {
              title: mState.title,
              description: mdBody,
              sources: cleanSrcs,
              status: "todo",
              priority: "p2",
              due_date: mState.dueDate || null,
              assignee_login: mState.assignee || null
            }
          : {
              title: mState.title,
              content_md: mdBody,
              sources: cleanSrcs
            };
        apiJson(ep, { method: "POST", body: JSON.stringify(body) }).then(function (r) {
          mState.saving = false;
          if (!r.ok) {
            mState.err = (r.data && r.data.error && r.data.error.message) || ("Save failed (HTTP " + r.status + ")");
            renderModal();
            return;
          }
          mState.saved = { kind: mState.kind, data: r.data };
          renderModal();
        }).catch(function (err) {
          mState.saving = false;
          mState.err = (err && err.message) || "Network error saving to Home.";
          renderModal();
        });
      }
    });
    document.body.appendChild(bd);
    renderModal();
  }

  function clearUserCache() {
    state.chat = [];
    state.threads = [];
    state.activeThreadId = "";
    state.attachments = [];
    state.activeWfpApp = null;
    state.historyOpen = false;
    var lsKeys = [
      GUEST_THREADS_KEY,
      PINNED_THREADS_KEY,
      "openaw.thread_sources_v1",
      "openaw.custom_mcp_v1",
      "openaw.byo_local_v1",
      AGENT_DRAFT_KEY
    ];
    for (var i = 0; i < lsKeys.length; i++) {
      try { localStorage.removeItem(lsKeys[i]); } catch (_) {}
    }
    var ssKeys = [
      TABS_SESSION_KEY,
      "openaw.byo_secrets_v1",
      "openaw.local_harness_tok_v1",
      "openaw.local_dec_snooze_v1",
      "openaw.saved_q"
    ];
    for (var j = 0; j < ssKeys.length; j++) {
      try { sessionStorage.removeItem(ssKeys[j]); } catch (_) {}
    }
    notifyThreadsChanged();
  }

  function openConnectModal(initialTab) {
    ensureStyles();
    var prev = document.getElementById("oaw3ConnectModal");
    if (prev) prev.remove();

    var slug = String(state.slug || "openaw").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "openaw";
    var initMap = { stack: "pc", agents: "harness", remote: "mcp", local: "mcp", external: "a2a" };
    var chosenKind = initMap[initialTab] || "";
    var wizStep = chosenKind ? 2 : 1; // 1 = Choose what to connect, 2 = Configure, 3 = Connected
    var chosenHarness = "antigravity";
    var mcpMode = "url"; // url | json
    var showInstallCmd = false;
    var serverKey = "aitherium-w-" + slug;
    var defaultMcpUrl = "https://mcp.aitherium.com/w/" + slug + "/mcp";
    var info = {
      workspace: slug,
      workspace_name: state.wsName || slug,
      mcp_url: defaultMcpUrl,
      device_pair_url: "https://a30.link/pair?workspace=" + encodeURIComponent(slug),
      device_pair_command: "adk login && adk connect w/" + slug + " --all",
      commands: {
        stack: "adk connect w/" + slug + " --stack",
        all: "adk connect w/" + slug + " --all",
        antigravity: "adk connect w/" + slug + " --antigravity",
        claude: "claude mcp add --transport http " + serverKey + " " + defaultMcpUrl,
        codex: "adk connect w/" + slug + " --codex",
        cursor: "adk connect w/" + slug + " --cursor",
        windsurf: "adk connect w/" + slug + " --windsurf",
        hermes: "adk connect w/" + slug + " --hermes"
      },
      aither_stack: {
        command: "adk connect w/" + slug + " --stack",
        install_command: "curl -fsSL https://a30.sh/install -o aither-install.sh && sh aither-install.sh"
      },
      harnesses: [
        { id: "antigravity", name: "Antigravity", command: "adk connect w/" + slug + " --antigravity" },
        { id: "claude", name: "Claude Code", command: "claude mcp add --transport http " + serverKey + " " + defaultMcpUrl },
        { id: "cursor", name: "Cursor", command: "adk connect w/" + slug + " --cursor" },
        { id: "codex", name: "Codex", command: "adk connect w/" + slug + " --codex" },
        { id: "windsurf", name: "Windsurf", command: "adk connect w/" + slug + " --windsurf" },
        { id: "hermes", name: "Hermes", command: "adk connect w/" + slug + " --hermes" }
      ],
      mcp_json_snippet: {
        mcpServers: (function () {
          var o = {};
          o[serverKey] = { type: "http", transport: "streamable-http", url: defaultMcpUrl };
          return o;
        })()
      },
      remote_presets: [
        { id: "linear", name: "Linear", url: "https://mcp.linear.app/mcp" },
        { id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp" },
        { id: "figma", name: "Figma", url: "https://mcp.figma.com/mcp" },
        { id: "stripe", name: "Stripe", url: "https://mcp.stripe.com" },
        { id: "github", name: "GitHub", url: "https://api.githubcopilot.com/mcp/" }
      ],
      connected_mcps: [],
      connected_agents: [],
      authenticated: Boolean(state.ctx && state.ctx.signedIn)
    };
    var statusMsg = "";
    var statusErr = false;

    var bd = document.createElement("div");
    bd.id = "oaw3ConnectModal";
    bd.className = "oaw3-conn-bd";
    bd.setAttribute("role", "dialog");
    bd.setAttribute("aria-modal", "true");
    bd.setAttribute("aria-label", "Connect Wizard");

    function closeModal() {
      document.removeEventListener("keydown", onEsc);
      bd.remove();
    }
    function onEsc(ev) { if (ev.key === "Escape") closeModal(); }
    document.addEventListener("keydown", onEsc);

    function refreshInfo(goStep3) {
      apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/connect/info", { method: "GET" })
        .then(function (r) {
          if (r && r.ok && r.data && r.data.ok) {
            info = Object.assign({}, info, r.data);
            if (goStep3) wizStep = 3;
            render();
          }
        }).catch(function () {});
    }

    function render() {
      var noticeHtml = statusMsg
        ? '<div class="oaw3-conn-msg ' + (statusErr ? 'err' : 'ok') + '">' + esc(statusMsg) + '</div>'
        : '';
      var stepDots =
        '<div style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted)">' +
          '<span style="color:' + (wizStep >= 1 ? 'var(--ink)' : 'var(--muted)') + ';font-weight:' + (wizStep === 1 ? '700' : '500') + '">1. Choose</span>' +
          '<span>›</span>' +
          '<span style="color:' + (wizStep >= 2 ? 'var(--ink)' : 'var(--muted)') + ';font-weight:' + (wizStep === 2 ? '700' : '500') + '">2. Connect</span>' +
          '<span>›</span>' +
          '<span style="color:' + (wizStep >= 3 ? 'var(--ink)' : 'var(--muted)') + ';font-weight:' + (wizStep === 3 ? '700' : '500') + '">3. Done</span>' +
        '</div>';

      var bodyHtml = "";
      var footLeft = wizStep > 1
        ? '<button type="button" class="oaw3-btn" data-w-back="1">← Back</button>'
        : '<span style="font-size:11.5px;color:var(--muted)">Workspace: w/' + esc(slug) + '</span>';
      var footRight = '<button type="button" class="oaw3-btn" data-c-close="1">Close</button>';

      if (wizStep === 1) {
        var choices = [
          { id: "harness", title: "A Coding Agent", desc: "Connect Antigravity, Claude Code, Cursor, Codex, Windsurf, or Hermes in 1 command." },
          { id: "a2a", title: "An External Agent (A2A)", desc: "Link your personal agent or a teammate's agent via Google A2A Agent Card or ACP." },
          { id: "pc", title: "My Computer / Local GPU", desc: "Pair your PC, Mac, or Linux machine via awdk / awsh to run local models and tools." },
          { id: "mcp", title: "An MCP Server", desc: "Attach Linear, Notion, GitHub, Figma, any HTTPS MCP URL, or mcp.json." }
        ];
        bodyHtml =
          '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">' +
            choices.map(function (ch) {
              return '<button type="button" class="oaw3-conn-item" data-w-pick="' + ch.id + '" style="cursor:pointer;text-align:left;padding:14px;transition:border-color .12s,transform .12s">' +
                '<b style="font-size:13.5px;color:var(--ink)">' + esc(ch.title) + '</b>' +
                '<span style="font-size:12px;color:var(--muted);line-height:1.4">' + esc(ch.desc) + '</span>' +
              '</button>';
            }).join("") +
          '</div>';
        var totalConn = (info.connected_mcps || []).length + (info.connected_agents || []).length;
        if (totalConn > 0) {
          footRight = '<button type="button" class="oaw3-btn" data-w-step="3">View Connected (' + totalConn + ')</button>' + footRight;
        }
      } else if (wizStep === 2) {
        if (chosenKind === "pc") {
          var stackCmd = (info.aither_stack && info.aither_stack.command) || ("adk connect w/" + slug + " --stack");
          var installCmd = (info.aither_stack && info.aither_stack.install_command) || "curl -fsSL https://a30.sh/install -o aither-install.sh && sh aither-install.sh";
          bodyHtml =
            '<div class="oaw3-inst-card">' +
              '<b style="font-size:14px">Run this in your terminal</b>' +
              '<span style="font-size:12px;color:var(--muted)">Pairs your machine with w/' + esc(slug) + ' using OAuth device flow — no keys to copy-paste.</span>' +
              '<div class="oaw3-inst-cmd"><code>' + esc(stackCmd) + '</code><button type="button" class="oaw3-btn pri" data-c-copy="' + esc(stackCmd) + '">Copy</button></div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
                '<button type="button" class="oaw3-cta-link" data-w-toggleinst="1">' + (showInstallCmd ? 'Hide installer' : "Don't have adk installed yet?") + '</button>' +
                '<a class="oaw3-cta-link" href="' + esc(info.device_pair_url) + '" target="_blank" rel="noopener noreferrer">Open browser pairing ↗</a>' +
              '</div>' +
              (showInstallCmd ? '<div class="oaw3-inst-cmd"><code>' + esc(installCmd) + '</code><button type="button" class="oaw3-btn" data-c-copy="' + esc(installCmd) + '">Copy</button></div>' : '') +
            '</div>';
          footRight = '<button type="button" class="oaw3-btn pri" data-w-step="3">I ran it →</button>';
        } else if (chosenKind === "harness") {
          var hList = info.harnesses || [];
          var selH = hList.find(function (x) { return x.id === chosenHarness; }) || hList[0] || { id: "antigravity", name: "Antigravity", command: "adk connect w/" + slug + " --antigravity" };
          bodyHtml =
            '<div class="oaw3-inst-card">' +
              '<b style="font-size:14px">Pick your coding agent</b>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                hList.map(function (h) {
                  return '<button type="button" class="oaw3-conn-tab' + (h.id === selH.id ? ' on' : '') + '" data-w-harness="' + esc(h.id) + '">' + esc(h.name) + '</button>';
                }).join("") +
              '</div>' +
              '<div class="oaw3-inst-cmd"><code>' + esc(selH.command) + '</code><button type="button" class="oaw3-btn pri" data-c-copy="' + esc(selH.command) + '">Copy</button></div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--muted)">' +
                '<span>Endpoint: <code style="color:var(--ink)">' + esc(info.mcp_url) + '</code></span>' +
                '<button type="button" class="oaw3-btn" data-c-dljson="1">Download .mcp.json</button>' +
              '</div>' +
            '</div>';
          footRight = '<button type="button" class="oaw3-btn pri" data-w-step="3">Done →</button>';
        } else if (chosenKind === "mcp") {
          var presetBtns = (info.remote_presets || []).map(function (pr) {
            return '<button type="button" class="oaw3-conn-tab" data-c-preset-name="' + esc(pr.name) + '" data-c-preset-url="' + esc(pr.url) + '">' + esc(pr.name) + '</button>';
          }).join("");
          bodyHtml =
            '<div class="oaw3-inst-card">' +
              '<div class="oaw3-conn-row">' +
                '<b style="font-size:14px">Add MCP Server</b>' +
                '<div style="display:flex;gap:4px">' +
                  '<button type="button" class="oaw3-conn-tab' + (mcpMode === "url" ? " on" : "") + '" data-w-mcpmode="url">HTTPS URL</button>' +
                  '<button type="button" class="oaw3-conn-tab' + (mcpMode === "json" ? " on" : "") + '" data-w-mcpmode="json">Paste mcp.json</button>' +
                '</div>' +
              '</div>' +
              (mcpMode === "url"
                ? '<div style="display:flex;gap:5px;flex-wrap:wrap">' + presetBtns + '</div>' +
                  '<div class="oaw3-conn-grid">' +
                    '<div class="oaw3-conn-field"><label for="oaw3ConnName">Name</label><input id="oaw3ConnName" type="text" placeholder="Linear, Notion, Custom…"></div>' +
                    '<div class="oaw3-conn-field"><label for="oaw3ConnUrl">MCP URL</label><input id="oaw3ConnUrl" type="url" placeholder="https://mcp.example.com/mcp"></div>' +
                  '</div>' +
                  '<input id="oaw3ConnAuth" type="hidden" value="oauth2_pkce">' +
                  '<input id="oaw3ConnSec" type="hidden" value="">'
                : '<div class="oaw3-conn-field"><label for="oaw3ConnMcpJson">Paste mcp.json</label><textarea id="oaw3ConnMcpJson" placeholder="{ &quot;mcpServers&quot;: { ... } }"></textarea></div>') +
            '</div>';
          footRight = mcpMode === "url"
            ? '<button type="button" class="oaw3-btn pri" data-c-addremote="1">Connect Server →</button>'
            : '<button type="button" class="oaw3-btn pri" data-c-addlocal="1">Import mcp.json →</button>';
        } else {
          bodyHtml =
            '<div class="oaw3-inst-card">' +
              '<b style="font-size:14px">Connect External Agent (Google A2A)</b>' +
              '<div class="oaw3-conn-grid">' +
                '<div class="oaw3-conn-field"><label for="oaw3AgName">Agent Name</label><input id="oaw3AgName" type="text" placeholder="Partner Agent"></div>' +
                '<div class="oaw3-conn-field"><label for="oaw3AgProto">Protocol</label><select id="oaw3AgProto"><option value="a2a">Google A2A (HTTPS Card)</option><option value="acp">Local ACP Binary</option></select></div>' +
              '</div>' +
              '<div class="oaw3-conn-field"><label for="oaw3AgTarget">Agent Card URL</label><input id="oaw3AgTarget" type="text" placeholder="https://agent.example.com/.well-known/agent.json"></div>' +
              '<input id="oaw3AgNs" type="hidden" value="' + esc(slug + ".*") + '">' +
              '<input id="oaw3AgHops" type="hidden" value="4">' +
            '</div>';
          footRight = '<button type="button" class="oaw3-btn pri" data-c-addagent="1">Connect Agent →</button>';
        }
      } else {
        var mcps = Array.isArray(info.connected_mcps) ? info.connected_mcps : [];
        var ags = Array.isArray(info.connected_agents) ? info.connected_agents : [];
        var connRows = mcps.map(function (m) {
          return '<div class="oaw3-conn-item"><div class="oaw3-conn-row"><b>' + esc(m.name) + '</b><button type="button" class="oaw3-btn" data-c-rm-kind="mcp" data-c-rm-id="' + esc(m.id) + '">Remove</button></div><div class="oaw3-conn-mono">' + esc(m.url || m.command || "MCP") + '</div></div>';
        }).concat(ags.map(function (a) {
          return '<div class="oaw3-conn-item"><div class="oaw3-conn-row"><b>' + esc(a.name) + '</b><button type="button" class="oaw3-btn" data-c-rm-kind="agent" data-c-rm-id="' + esc(a.id) + '">Remove</button></div><div class="oaw3-conn-mono">' + esc(a.agent_card_url || a.command || "A2A") + '</div></div>';
        })).join("");
        bodyHtml =
          '<div class="oaw3-inst-card">' +
            '<b style="font-size:14px">Connected to w/' + esc(slug) + '</b>' +
            (connRows || '<span style="font-size:12.5px;color:var(--muted)">Ready — run the command in your terminal or add a server to see live connections here.</span>') +
          '</div>';
        footLeft = '<button type="button" class="oaw3-btn" data-w-step="1">+ Connect another</button>';
        footRight = '<button type="button" class="oaw3-btn pri" data-c-close="1">Done</button>';
      }

      bd.innerHTML =
        '<div class="oaw3-conn-dlg" style="width:min(620px,100%)">' +
          '<div class="oaw3-inst-hd">' +
            '<div><h2>Connect Your Own Agent · w/' + esc(slug) + '</h2><div style="font-size:12px;color:var(--muted);margin:2px 0 6px">Bring Claude Code, Codex, Cursor, Antigravity, Hermes, awdk, or any MCP / Google A2A agent into this workspace.</div>' + stepDots + '</div>' +
            '<button type="button" class="oaw3-inst-x" data-c-close="1" aria-label="Close">&times;</button>' +
          '</div>' +
          noticeHtml +
          bodyHtml +
          '<div class="oaw3-inst-ft"><div>' + footLeft + '</div><div class="oaw3-inst-ft-acts">' + footRight + '</div></div>' +
        '</div>';

      bd.querySelectorAll("[data-c-close]").forEach(function (b) { b.onclick = closeModal; });
      bd.querySelectorAll("[data-w-pick]").forEach(function (b) {
        b.onclick = function () { chosenKind = b.getAttribute("data-w-pick"); wizStep = 2; statusMsg = ""; statusErr = false; render(); };
      });
      bd.querySelectorAll("[data-w-back]").forEach(function (b) {
        b.onclick = function () { wizStep = Math.max(1, wizStep - 1); statusMsg = ""; statusErr = false; render(); };
      });
      bd.querySelectorAll("[data-w-step]").forEach(function (b) {
        b.onclick = function () { wizStep = Number(b.getAttribute("data-w-step") || 1); statusMsg = ""; statusErr = false; render(); };
      });
      bd.querySelectorAll("[data-w-toggleinst]").forEach(function (b) {
        b.onclick = function () { showInstallCmd = !showInstallCmd; render(); };
      });
      bd.querySelectorAll("[data-w-harness]").forEach(function (b) {
        b.onclick = function () { chosenHarness = b.getAttribute("data-w-harness") || "antigravity"; render(); };
      });
      bd.querySelectorAll("[data-w-mcpmode]").forEach(function (b) {
        b.onclick = function () { mcpMode = b.getAttribute("data-w-mcpmode") || "url"; render(); };
      });
      bd.querySelectorAll("[data-c-copy]").forEach(function (b) {
        b.onclick = function () {
          var txt = b.getAttribute("data-c-copy") || "";
          if (navigator.clipboard && txt) {
            navigator.clipboard.writeText(txt).then(function () {
              var orig = b.textContent;
              b.textContent = "Copied";
              setTimeout(function () { b.textContent = orig; }, 1400);
            }).catch(function () {});
          }
        };
      });
      bd.querySelectorAll("[data-c-dljson]").forEach(function (b) {
        b.onclick = function () {
          try {
            var blob = new Blob([JSON.stringify(info.mcp_json_snippet || {}, null, 2) + "\n"], { type: "application/json;charset=utf-8" });
            var a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "mcp-" + slug + ".json";
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
          } catch (_) {}
        };
      });
      bd.querySelectorAll("[data-c-preset-url]").forEach(function (b) {
        b.onclick = function () {
          var nEl = bd.querySelector("#oaw3ConnName");
          var uEl = bd.querySelector("#oaw3ConnUrl");
          if (nEl) nEl.value = b.getAttribute("data-c-preset-name") || "";
          if (uEl) uEl.value = b.getAttribute("data-c-preset-url") || "";
        };
      });
      bd.querySelectorAll("[data-c-addremote]").forEach(function (b) {
        b.onclick = function () {
          var nameVal = String((bd.querySelector("#oaw3ConnName") || {}).value || "").trim();
          var urlVal = String((bd.querySelector("#oaw3ConnUrl") || {}).value || "").trim();
          if (!urlVal) { statusErr = true; statusMsg = "Enter an MCP HTTPS URL first."; render(); return; }
          b.disabled = true;
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/connect/mcp", {
            method: "POST",
            body: JSON.stringify({ name: nameVal || urlVal.replace(/^https?:\/\//i, "").split("/")[0], transport: "http", url: urlVal, auth_mode: "oauth2_pkce" })
          }).then(function (r) {
            if (r && r.ok && r.data && r.data.ok) {
              statusErr = false;
              statusMsg = "Connected " + (r.data.mcp && r.data.mcp.name || nameVal || "MCP server") + ".";
              refreshInfo(true);
            } else {
              statusErr = true;
              statusMsg = (r && r.data && r.data.error && r.data.error.message) || ("Sign in as workspace owner to add MCP servers.");
              render();
            }
          }).catch(function (err) {
            statusErr = true; statusMsg = String(err); render();
          });
        };
      });
      bd.querySelectorAll("[data-c-addlocal]").forEach(function (b) {
        b.onclick = function () {
          var rawJson = String((bd.querySelector("#oaw3ConnMcpJson") || {}).value || "").trim();
          if (!rawJson) { statusErr = true; statusMsg = "Paste your mcp.json first."; render(); return; }
          b.disabled = true;
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/connect/mcp", {
            method: "POST",
            body: JSON.stringify({ mcp_json: rawJson })
          }).then(function (r) {
            if (r && r.ok && r.data && r.data.ok) {
              statusErr = false;
              statusMsg = "Imported " + (r.data.added_count || 1) + " local MCP server(s).";
              refreshInfo(true);
            } else {
              statusErr = true;
              statusMsg = (r && r.data && r.data.error && r.data.error.message) || ("Import failed.");
              render();
            }
          }).catch(function (err) {
            statusErr = true; statusMsg = String(err); render();
          });
        };
      });
      bd.querySelectorAll("[data-c-addagent]").forEach(function (b) {
        b.onclick = function () {
          var nameVal = String((bd.querySelector("#oaw3AgName") || {}).value || "").trim();
          var protoVal = String((bd.querySelector("#oaw3AgProto") || {}).value || "a2a");
          var targetVal = String((bd.querySelector("#oaw3AgTarget") || {}).value || "").trim();
          if (!targetVal) { statusErr = true; statusMsg = "Enter the Agent Card URL first."; render(); return; }
          var payload = protoVal === "a2a"
            ? { name: nameVal || "External Agent", protocol: "a2a", agent_card_url: targetVal, allowed_namespaces: [slug + ".*"], max_read_hops: 4 }
            : { name: nameVal || "External Agent", protocol: "acp", command: targetVal, allowed_namespaces: [slug + ".*"], max_read_hops: 4 };
          b.disabled = true;
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/connect/agent", {
            method: "POST",
            body: JSON.stringify(payload)
          }).then(function (r) {
            if (r && r.ok && r.data && r.data.ok) {
              statusErr = false;
              statusMsg = "Connected " + (nameVal || "agent") + ".";
              refreshInfo(true);
            } else {
              statusErr = true;
              statusMsg = (r && r.data && r.data.error && r.data.error.message) || ("Sign in as workspace owner to connect agents.");
              render();
            }
          }).catch(function (err) {
            statusErr = true; statusMsg = String(err); render();
          });
        };
      });
      bd.querySelectorAll("[data-c-rm-id]").forEach(function (b) {
        b.onclick = function () {
          var kind = b.getAttribute("data-c-rm-kind");
          var id = b.getAttribute("data-c-rm-id");
          b.disabled = true;
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/connect/" + encodeURIComponent(kind) + "/" + encodeURIComponent(id), {
            method: "DELETE"
          }).then(function () {
            statusErr = false;
            statusMsg = "Removed connection.";
            refreshInfo(false);
          }).catch(function () { b.disabled = false; });
        };
      });
    }

    document.body.appendChild(bd);
    render();
    refreshInfo();
  }

  window.OpenAW3Pane = {
    mount: mount,
    clearUserCache: clearUserCache,
    openSaveToHomeModal: openSaveToHomeModal,
    syncGlobalDock: syncGlobalDock,
    startAgentCreator: startAgentCreator,
    openInstallModal: openInstallModal,
    openConnectModal: openConnectModal,
    openTabById: openTabById,
    openTab: function (tabId) { state.userPickedTab = true; openTab(tabId); },
    openLinuxOS: function () { state.userPickedTab = true; openTab("Linux OS"); },
    openAwnixOS: function () { state.userPickedTab = true; openTab("Linux OS"); },
    openWorkspaceOs: function (wsWindow, wsSlug, wsName, wsTag) {
      state.userPickedTab = true;
      state.forceWsOs = true;
      if (wsSlug) state.slug = String(wsSlug).toLowerCase();
      if (wsName) state.wsName = wsName;
      if (wsTag) state.wsTag = wsTag;
      if (wsWindow) state.pendingWsWindow = String(wsWindow);
      if (state.tabs.indexOf("Workspace") === -1) state.tabs.unshift("Workspace");
      state.activeTab = "Workspace";
      state.rightOpen = true;
      state.menuOpen = false;
      persistTabsState();
      draw();
      syncGlobalAskBar();
    },
    execInLinux: execInBrowserLinux,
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
    },
    submitPrompt: function (prompt, opts) {
      if (opts && opts.mode) state.mode = opts.mode;
      if (opts && opts.compute) state.compute = opts.compute;
      draw();
      if (prompt) submitQuestion(prompt);
    },
    setMode: function (m) {
      if (m) state.mode = m;
      draw();
    },
    getThreads: function () {
      var list = (state.threads && state.threads.length) ? state.threads : readGuestThreads();
      return {
        threads: list.slice(),
        activeId: state.activeThreadId || "",
        loading: Boolean(state.loading),
        pinnedIds: readPinnedThreads()
      };
    },
    refreshThreads: function () {
      return loadChatThreads();
    },
    refreshQuota: function () {
      return fetchServerQuota(true);
    },
    openThread: function (tid) {
      return openChatThread(tid);
    },
    newChat: function (wsSlug, wsName, wsTag) {
      state.activeThreadId = "";
      state.chat = [];
      state.attachments = [];
      state.historyOpen = false;
      if (state.agentCreator) state.agentCreator.active = false;
      if (wsSlug === "__none__") {
        state.wsScoped = false;
      } else if (wsSlug) {
        state.wsScoped = true;
        state.slug = String(wsSlug).toLowerCase();
        if (wsName) state.wsName = wsName;
        state.wsTag = wsTag || ("w/" + state.slug);
      }
      draw();
      notifyThreadsChanged();
      var qNew = document.getElementById("oaw3Q");
      if (qNew) setTimeout(function () { qNew.focus(); }, 20);
    },
    togglePinThread: function (tid) {
      if (!tid) return;
      var pins = readPinnedThreads();
      var idx = pins.indexOf(tid);
      if (idx >= 0) pins.splice(idx, 1);
      else pins.unshift(tid);
      writePinnedThreads(pins);
      notifyThreadsChanged();
    },
    deleteThread: function (tid) {
      return deleteChatThread(tid);
    },
    renameThread: function (tid) {
      return renameChatThread(tid);
    }
  };

  /* =====================================================================
   * NATIVE 12-AGENT WORKFORCE STORE (LEFT SIDEBAR + 3-PANE WORKBENCH)
   * Strictly non-commercial: zero dollar prices, zero checkout flows.
   * ===================================================================== */
  var WF_DEPARTMENTS = [
    { id: "executive", label: "Executive" },
    { id: "research", label: "Research" },
    { id: "growth", label: "Growth" },
    { id: "revenue", label: "Revenue" },
    { id: "engineering", label: "Engineering" },
    { id: "security", label: "Security" }
  ];
  var WF_FALLBACK_PACKS = [
    { id: "atlas", name: "Atlas", role: "Platform Brain & Executive Orchestrator", department: "executive", department_label: "Executive & Ops", visibility: "public", skill: "executive-decision-routing.md", install_cmd: "adk hire atlas" },
    { id: "lyra", name: "Lyra", role: "Research & Knowledge Synthesis Lead", department: "research", department_label: "Research & Knowledge", visibility: "public", skill: "evidence-research-brief.md", install_cmd: "adk hire lyra" },
    { id: "hera", name: "Hera", role: "Chief Marketing Officer & Growth Strategist", department: "growth", department_label: "Growth & Content", visibility: "public", skill: "campaign-gtm-planning.md", install_cmd: "adk hire hera" },
    { id: "saga", name: "Saga", role: "Storytelling, Narrative & Content Lead", department: "growth", department_label: "Growth & Content", visibility: "public", skill: "narrative-draft-staging.md", install_cmd: "adk hire saga" },
    { id: "iris", name: "Iris", role: "Creative Director & Media Forge", department: "growth", department_label: "Growth & Content", visibility: "public", skill: "creative-direction-pipeline.md", install_cmd: "adk hire iris" },
    { id: "prospero", name: "Prospero", role: "VP Sales & Revenue Pipeline", department: "revenue", department_label: "Finance & Revenue", visibility: "public", skill: "pipeline-qualification.md", install_cmd: "adk hire prospero" },
    { id: "plutus", name: "Plutus", role: "Chief Finance Officer & Financial Governance", department: "revenue", department_label: "Finance & Revenue", visibility: "private", skill: "ledger-watchdog.md", install_cmd: "adk hire plutus" },
    { id: "vesta", name: "Vesta", role: "Grants & Nonprofit Compliance Specialist", department: "revenue", department_label: "Finance & Revenue", visibility: "public", skill: "grant-compliance-desk.md", install_cmd: "adk hire vesta" },
    { id: "demiurge", name: "Demiurge", role: "Code Architect & Software Craftsman", department: "engineering", department_label: "Engineering & QA", visibility: "public", skill: "architecture-code-craft.md", install_cmd: "adk hire demiurge" },
    { id: "hydra", name: "Hydra", role: "QA & Code Review Guardian", department: "engineering", department_label: "Engineering & QA", visibility: "public", skill: "qa-regression-audit.md", install_cmd: "adk hire hydra" },
    { id: "vera", name: "Vera", role: "Technical Documentation & Release Writer", department: "engineering", department_label: "Engineering & QA", visibility: "public", skill: "docs-spec-gardening.md", install_cmd: "adk hire vera" },
    { id: "athena", name: "Athena", role: "Security & Compliance Oracle", department: "security", department_label: "Security & Infra", visibility: "public", skill: "security-audit-dlp.md", install_cmd: "adk hire athena" },
    { id: "prometheus", name: "Prometheus", role: "Infrastructure & DevOps Titan", department: "security", department_label: "Security & Infra", visibility: "public", skill: "infra-topology-ops.md", install_cmd: "adk hire prometheus" }
  ];
  var wfCache = {
    loaded: false,
    loading: false,
    packs: WF_FALLBACK_PACKS.slice(),
    presets: [
      { id: "all_12", label: "All 12 Workforce Agents" },
      { id: "engineering_team", label: "Engineering Team" },
      { id: "growth_studio", label: "Growth Studio" },
      { id: "revenue_desk", label: "Revenue Desk" },
      { id: "executive_ops", label: "Executive Ops" },
      { id: "security_infra", label: "Security & Infra" }
    ],
    roomHired: {},
    roomFetching: {},
    listeners: []
  };

  function wfNotify() {
    wfCache.listeners.forEach(function (fn) {
      try { fn(); } catch (_) {}
    });
    try { window.dispatchEvent(new CustomEvent("openaw:workforce-updated")); } catch (_) {}
  }

  function wfDeepStudioUrl(id) {
    var k = String(id || "").toLowerCase();
    if (k === "iris") return "https://eusyra.com/";
    if (k === "athena") return "https://studio.aitherium.com/microsec";
    if (k === "vesta") return "https://www.openaw.org/grants";
    return "https://studio.aitherium.com/" + encodeURIComponent(k);
  }

  function wfA2aCardUrl(id, slug) {
    var k = String(id || "").toLowerCase();
    var origin = window.location.origin || "https://www.openaw.org";
    var roomInfo = slug ? wfCache.roomHired[String(slug).toLowerCase()] : null;
    if (roomInfo && roomInfo.cards && roomInfo.cards[k]) return roomInfo.cards[k];
    return origin + "/.well-known/a2a/aitherium/" + encodeURIComponent(k) + "/agent.json";
  }

  function wfLoadCatalog() {
    if (wfCache.loaded || wfCache.loading) return Promise.resolve(wfCache.packs);
    wfCache.loading = true;
    return fetch("/api/workforce", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        wfCache.loading = false;
        if (d && Array.isArray(d.packs) && d.packs.length) {
          var specialists = Array.isArray(d.specialist_packs) ? d.specialist_packs : [];
          wfCache.packs = d.packs.concat(specialists);
          if (Array.isArray(d.presets) && d.presets.length) wfCache.presets = d.presets;
          wfCache.loaded = true;
          wfNotify();
        }
        return wfCache.packs;
      })
      .catch(function () {
        wfCache.loading = false;
        return wfCache.packs;
      });
  }

  function wfLoadRoom(slug, force) {
    var clean = String(slug || "").trim().toLowerCase();
    if (!clean) return Promise.resolve({ ids: [], cards: {} });
    if (!force && wfCache.roomHired[clean]) return Promise.resolve(wfCache.roomHired[clean]);
    if (wfCache.roomFetching[clean]) return wfCache.roomFetching[clean];
    var p = fetch("/api/workspaces/" + encodeURIComponent(clean) + "/workforce/bundle.json", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        delete wfCache.roomFetching[clean];
        var ids = [];
        var cards = {};
        if (d && Array.isArray(d.packs)) {
          d.packs.forEach(function (pk) {
            if (pk && pk.id) {
              var pid = String(pk.id).toLowerCase();
              ids.push(pid);
              if (pk.a2a_card_url) cards[pid] = pk.a2a_card_url;
            }
          });
        }
        if (d && Array.isArray(d.twins)) {
          d.twins.forEach(function (tw) {
            var pid = String((tw && (tw.pack_id || tw.slug)) || "").toLowerCase();
            if (pid && ids.indexOf(pid) === -1) ids.push(pid);
            if (pid && tw && tw.a2a_card_url) cards[pid] = tw.a2a_card_url;
          });
        }
        wfCache.roomHired[clean] = { ids: ids, cards: cards };
        wfNotify();
        return wfCache.roomHired[clean];
      })
      .catch(function () {
        delete wfCache.roomFetching[clean];
        wfCache.roomHired[clean] = { ids: [], cards: {} };
        return wfCache.roomHired[clean];
      });
    wfCache.roomFetching[clean] = p;
    return p;
  }

  function wfProvisionIntoRoom(slug, payload) {
    var clean = String(slug || "").trim().toLowerCase();
    if (!clean) return Promise.resolve({ ok: false, status: 400, error: "Select a Company Room first." });
    return fetch("/api/workspaces/" + encodeURIComponent(clean) + "/workforce/provision", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload || {})
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (r.ok) {
            return wfLoadRoom(clean, true).then(function () {
              return { ok: true, status: r.status, data: data };
            });
          }
          return {
            ok: false,
            status: r.status,
            error: (data && (data.message || (data.error && data.error.message) || data.error)) || ("HTTP " + r.status)
          };
        });
      })
      .catch(function (err) {
        return { ok: false, status: 0, error: String((err && err.message) || "Network error") };
      });
  }

  function wfDispatchA2a(agentId, promptText, slug) {
    var k = String(agentId || "").trim().toLowerCase();
    var clean = String(slug || "").trim().toLowerCase();
    return fetch("/api/mesh/a2a/agents/wf_" + encodeURIComponent(k) + "/rpc", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "wf_" + Date.now(),
        method: "tasks/send",
        params: {
          message: { role: "user", parts: [{ type: "text", text: String(promptText || "") }] },
          metadata: { room_slug: clean || null, execution_mode: "managed_cloud_twin" }
        }
      })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          return { ok: r.ok && !data.error, status: r.status, data: data };
        });
      })
      .catch(function (err) {
        return { ok: false, status: 0, error: String((err && err.message) || "Network error") };
      });
  }

  window.OpenAWWorkforceStore = {
    departments: WF_DEPARTMENTS,
    getPacks: function () { return wfCache.packs; },
    getPack: function (id) {
      var k = String(id || "").toLowerCase();
      return wfCache.packs.find(function (p) { return p && p.id === k; }) || null;
    },
    getPresets: function () { return wfCache.presets; },
    getRoomHiredIds: function (slug) {
      var clean = String(slug || "").trim().toLowerCase();
      var info = clean ? wfCache.roomHired[clean] : null;
      return info && Array.isArray(info.ids) ? info.ids : [];
    },
    deepStudioUrl: wfDeepStudioUrl,
    a2aCardUrl: wfA2aCardUrl,
    loadCatalog: wfLoadCatalog,
    loadRoom: wfLoadRoom,
    provisionIntoRoom: wfProvisionIntoRoom,
    dispatchA2a: wfDispatchA2a,
    subscribe: function (fn) {
      if (typeof fn === "function") wfCache.listeners.push(fn);
    }
  };
})();
