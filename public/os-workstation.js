/* openAW Native awsh Terminals Multiplexer & AitherOS Online Living Desktop Workstation
 * Strict-CSP safe (zero inline handlers), zero-overflow Aitherium Obsidian UI.
 * Exposes window.OpenAWTerminalsPanel and window.OpenAWDesktopOS.
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-os-workstation-styles-v4";

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === "className") node.className = String(v);
        else if (k === "text") node.textContent = String(v);
        else if (k === "value") node.value = String(v);
        else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "open") { if (v) node.open = true; }
        else if (k.indexOf("on") === 0 && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, v === true ? "" : String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c === undefined || c === null || c === false) continue;
        node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
      }
    }
    return node;
  }

  function ensureStyles() {
    ["openaw-os-workstation-styles", "openaw-os-workstation-styles-v2", "openaw-os-workstation-styles-v3"].forEach(function (id) {
      var prev = document.getElementById(id);
      if (prev) prev.remove();
    });
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".oaw-term,.oaw-os,.oaw-beam,.oaw-pty{box-sizing:border-box;width:100%;max-width:100%;min-width:0;color:var(--ink);font-family:var(--font,Inter,system-ui,-apple-system,sans-serif);overflow-x:hidden}",
      ".oaw-term *,.oaw-os *,.oaw-beam *,.oaw-pty *{box-sizing:border-box;min-width:0}",
      ".oaw-term{padding:18px 20px 32px}",
      ".oaw-term-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px}",
      ".oaw-term-title{margin:0;font-size:18px;font-weight:750;letter-spacing:-0.02em;color:var(--ink)}",
      ".oaw-term-sub{margin:3px 0 0;font-size:12.5px;color:var(--muted)}",
      ".oaw-term-shell{background:var(--paper,var(--bg));border:1px solid var(--line);border-radius:12px;overflow:hidden}",
      ".oaw-term-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 10px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)}",
      ".oaw-term-tab{appearance:none;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--muted);border-radius:7px;padding:5px 10px;font-family:var(--mono,'JetBrains Mono',monospace);font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}",
      ".oaw-term-tab.is-on{border-color:var(--accent);color:var(--accent);background:var(--active,var(--accent-soft))}",
      ".oaw-term-ctl{display:grid;grid-template-columns:1.2fr 1fr 1fr auto;gap:8px;padding:12px;border-bottom:1px solid var(--line);background:var(--side,var(--surface-2))}",
      "@media(max-width:860px){.oaw-term-ctl{grid-template-columns:1fr}}",
      ".oaw-term-in,.oaw-term-sel{width:100%;background:var(--paper,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:7px 10px;font-size:12.5px}",
      ".oaw-term-body{padding:14px;font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:12px;line-height:1.55;color:var(--ink);min-height:260px;background:var(--code-bg,var(--paper))}",
      ".oaw-term-prompt{color:var(--ok,var(--accent))}",
      ".oaw-term-dim{color:var(--muted)}",
      ".oaw-term-cmd{margin:8px 0;padding:10px 12px;border-radius:8px;background:var(--sheet,var(--surface));border:1px solid var(--line);color:var(--ink);white-space:pre-wrap;word-break:break-word}",
      ".oaw-term-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 12px;background:var(--sheet,var(--surface));border-top:1px solid var(--line);font-size:11.5px;color:var(--muted)}",
      ".oaw-term-fallback{margin-top:12px;border:1px solid var(--line);border-radius:9px;background:var(--sheet,var(--surface));padding:8px 12px}",
      ".oaw-term-fallback summary{cursor:pointer;font-size:12px;font-weight:650;color:var(--muted);list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".oaw-term-fallback summary:hover{color:var(--ink)}",
      ".oaw-btn{appearance:none;border:1px solid var(--line);background:var(--surface-2,var(--side));color:var(--ink);border-radius:8px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px;text-decoration:none;white-space:nowrap}",
      ".oaw-btn:hover{border-color:var(--accent);text-decoration:none}",
      ".oaw-btn:disabled{opacity:0.5;cursor:not-allowed}",
      ".oaw-btn-pri{background:var(--accent);color:var(--accent-ink,var(--on-accent));border-color:var(--accent);font-weight:700}",
      ".oaw-btn-danger{background:var(--danger-soft,var(--accent-soft));color:var(--danger,var(--err));border-color:var(--danger,var(--err))}",
      ".oaw-btn-sm{padding:4px 9px;font-size:11.5px}",
      ".oaw-pill{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-family:var(--mono,'JetBrains Mono',monospace);font-size:10.5px;font-weight:650;background:var(--accent-soft);color:var(--accent);border:1px solid var(--line)}",
      ".oaw-pill-ok{background:var(--accent-soft);color:var(--accent);border-color:var(--accent-line,var(--accent))}",
      ".oaw-pill-warn{background:var(--gold-soft,var(--accent-soft));color:var(--gold,var(--amber));border-color:var(--gold-line,var(--gold))}",
      ".oaw-pill-bad{background:var(--danger-soft,var(--accent-soft));color:var(--danger,var(--err));border-color:var(--berry-line,var(--danger))}",
      ".oaw-pill-muted{background:var(--surface-2,var(--side));color:var(--muted);border-color:var(--line)}",
      /* Live In-Browser awbeam Remote Desktop Canvas */
      ".oaw-beam{display:flex;flex-direction:column;background:var(--paper,var(--bg));border:1px solid var(--line);border-radius:12px;overflow:hidden}",
      ".oaw-beam.is-fs{position:fixed;inset:0;z-index:9995;border-radius:0;border:0;height:100dvh}",
      ".oaw-beam-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 12px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)}",
      ".oaw-beam-bar-l,.oaw-beam-bar-r{display:flex;align-items:center;gap:7px;flex-wrap:wrap}",
      ".oaw-beam-viewport{position:relative;flex:1;min-height:420px;max-height:72vh;background:var(--code-bg,var(--paper));display:flex;align-items:center;justify-content:center;overflow:hidden}",
      ".oaw-beam.is-fs .oaw-beam-viewport{max-height:none;min-height:0}",
      ".oaw-beam-canvas{display:block;max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;outline:none;cursor:crosshair;touch-action:none}",
      ".oaw-beam-canvas.is-readonly{cursor:default}",
      ".oaw-beam-canvas:focus{box-shadow:inset 0 0 0 2px var(--accent)}",
      ".oaw-beam-overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px;text-align:center;background:var(--paper,var(--bg));color:var(--muted);font-size:13px}",
      ".oaw-beam-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 12px;background:var(--sheet,var(--surface));border-top:1px solid var(--line);font-family:var(--mono,'JetBrains Mono',monospace);font-size:11px;color:var(--muted)}",
      /* Live In-Browser awsh Interactive PTY Terminal */
      ".oaw-pty{display:flex;flex-direction:column;background:var(--code-bg,var(--paper));border:1px solid var(--line);border-radius:10px;overflow:hidden}",
      ".oaw-pty-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 10px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)}",
      ".oaw-pty-screen{flex:1;min-height:300px;max-height:480px;overflow-y:auto;padding:12px 14px;font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:12.5px;line-height:1.45;color:var(--ink);background:var(--code-bg,var(--paper));white-space:pre-wrap;word-break:break-word;outline:none;cursor:text}",
      ".oaw-pty-screen:focus{box-shadow:inset 0 0 0 2px var(--accent)}",
      ".oaw-pty-cursor{display:inline-block;width:7px;height:14px;vertical-align:text-bottom;background:var(--accent);margin-left:1px;opacity:0.85}",
      ".oaw-pty-inputrow{display:flex;align-items:center;gap:6px;padding:7px 10px;background:var(--side,var(--surface-2));border-top:1px solid var(--line)}",
      ".oaw-pty-input{flex:1;background:var(--paper,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:6px 10px;font-family:var(--mono,'JetBrains Mono',monospace);font-size:12px}",
      ".oaw-pty-input:focus{outline:none;border-color:var(--accent)}",
      ".oaw-ansi-bold{font-weight:700}",
      ".oaw-ansi-dim{color:var(--muted)}",
      ".oaw-ansi-red{color:var(--danger,var(--err))}",
      ".oaw-ansi-green{color:var(--ok,var(--emerald))}",
      ".oaw-ansi-yellow{color:var(--gold,var(--amber))}",
      ".oaw-ansi-blue{color:var(--info,var(--accent-2))}",
      ".oaw-ansi-magenta{color:var(--accent-2,var(--accent))}",
      ".oaw-ansi-cyan{color:var(--accent)}",
      ".oaw-ansi-white{color:var(--ink)}",
      /* AitherOS Online Workspace OS Shell (Unified awnix Linux 7 + All Workspace Apps) */
      "body.oaw-os-active .space-crumb,body.oaw-os-active .space-banner,body.oaw-os-active .space-tabs{display:none !important}",
      "body.oaw-os-active #main{padding-bottom:0 !important;overflow:hidden !important}",
      "body.oaw-os-active .oaw-os:not(.is-fs){height:calc(100dvh - var(--banner,0px) - var(--aither-cbar-h,0px)) !important;min-height:0 !important;border-top:0 !important}",
      ".oaw-os{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;background:var(--paper,var(--bg));border-top:1px solid var(--line);position:relative}",
      "body.oaw3-gask-on:not(.oaw-os-active) #main .oaw-os:not(.is-fs){height:calc(100dvh - 186px);min-height:0}",
      ".oaw-os.is-embedded{height:100% !important;min-height:0 !important;border-top:0}",
      ".oaw-os.is-narrow .oaw-os-topbar{padding:5px 8px;gap:5px}",
      ".oaw-os.is-narrow .oaw-os-brand{gap:5px;flex-wrap:nowrap;min-width:0;max-width:100%}",
      ".oaw-os.is-narrow .oaw-os-brand-lbl,.oaw-os.is-narrow .oaw-os-dot,.oaw-os.is-narrow .oaw-mb-status,.oaw-os.is-narrow .oaw-os-wide-only{display:none !important}",
      ".oaw-os.is-narrow .oaw-mb-seg{max-width:100%;overflow:hidden}",
      ".oaw-os.is-narrow .oaw-mb-seg button{white-space:nowrap;padding:3px 8px;font-size:11px}",
      ".oaw-os.is-narrow .oaw-os-stage{min-width:0;flex:1}",
      ".oaw-os.is-fs{position:fixed;inset:0;z-index:9990;height:100dvh;min-height:100dvh;border-top:0}",
      ".oaw-os-topbar{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:4px 8px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line);flex:none}",
      ".oaw-os-topbar::-webkit-scrollbar{display:none}",
      ".oaw-os-brand{display:flex;align-items:center;gap:7px;font-weight:750;font-size:13px;color:var(--ink)}",
      ".oaw-os-dot{width:8px;height:8px;border-radius:999px;background:var(--ok,var(--accent))}",
      ".oaw-os-chans{display:flex;align-items:center;gap:4px;flex-wrap:wrap}",
      ".oaw-os-ch{appearance:none;border:1px solid transparent;background:transparent;color:var(--muted);padding:4px 9px;border-radius:7px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".oaw-os-ch:hover{color:var(--ink);background:var(--hover)}",
      ".oaw-os-ch.is-on{background:var(--active,var(--accent-soft));color:var(--accent);border-color:var(--accent)}",
      ".oaw-os-switcher{display:inline-flex;align-items:center;gap:3px;padding:2px;border-radius:999px;background:var(--paper,var(--bg));border:1px solid var(--line)}",
      ".oaw-os-mode{appearance:none;border:0;background:transparent;color:var(--muted);padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:650;cursor:pointer;transition:background .12s,color .12s}",
      ".oaw-os-mode.is-on{background:var(--active,var(--accent-soft));color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}",
      ".oaw-os-body{flex:1;display:flex;min-height:0;overflow:hidden;position:relative}",
      ".oaw-os-rail-scrim{position:absolute;inset:0;z-index:35;background:rgba(0,0,0,.38);backdrop-filter:blur(1px)}",
      ".oaw-os-rail{position:absolute;top:0;bottom:0;left:0;width:min(256px,86%);z-index:40;display:flex;flex-direction:column;padding:0;background:var(--side,var(--sheet));border-right:1px solid var(--line);overflow:hidden;box-shadow:14px 0 36px rgba(0,0,0,.52)}",
      ".oaw-os-rail-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line);font-size:12px;font-weight:700;color:var(--ink)}",
      ".oaw-os-rail-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:6px 8px 12px;display:flex;flex-direction:column;gap:2px}",
      ".oaw-os-rail-foot{flex:0 0 auto;padding:8px;border-top:1px solid var(--line);background:var(--side,var(--sheet));display:grid;gap:6px}",
      ".oaw-os-rail-switch{width:100%;justify-content:center;white-space:normal !important;word-break:break-word;text-align:center;font-size:11.5px;line-height:1.3;padding:7px 8px}",
      ".oaw-os-rail-sec{font:700 10px var(--mono,'JetBrains Mono',monospace);text-transform:uppercase;letter-spacing:.08em;color:var(--ink-2,var(--muted));padding:9px 8px 3px}",
      ".oaw-os-appbtn{appearance:none;border:1px solid transparent;background:transparent;color:var(--ink-2,var(--ink));padding:6px 8px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:8px;text-align:left;white-space:nowrap;width:100%;overflow:hidden;flex:none}",
      ".oaw-os-appbtn>span:nth-child(2){overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}",
      ".oaw-os-appbtn:hover{color:var(--ink);background:var(--hover)}",
      ".oaw-os-appbtn.is-on{background:var(--active,var(--accent-soft));color:var(--ink);border-color:var(--accent)}",
      ".oaw-os-appic{font-family:var(--mono,'JetBrains Mono',monospace);font-size:11px;width:22px;height:22px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface-2,var(--sheet));border:1px solid var(--line);color:var(--ink);flex:none}",
      ".oaw-os-appic.t-pri{color:var(--accent);border-color:var(--accent);background:var(--accent-soft,var(--surface-2))}",
      ".oaw-os-appic.t-sec{color:var(--accent-2,var(--info));border-color:var(--accent-2,var(--info));background:var(--accent-2-soft,var(--info-soft))}",
      ".oaw-os-appic.t-gold{color:var(--gold);border-color:var(--gold-line,var(--gold));background:var(--gold-soft)}",
      ".oaw-os-appic.t-ok{color:var(--ok);border-color:var(--emerald-line,var(--ok));background:var(--ok-soft)}",
      ".oaw-os-appic.t-info{color:var(--info,var(--accent));border-color:var(--info,var(--accent));background:var(--info-soft,var(--surface-2))}",
      ".oaw-os-appbtn.is-on .oaw-os-appic{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}",
      ".oaw-os-appbadge{margin-left:auto;font:700 10px var(--mono,'JetBrains Mono',monospace);padding:2px 6px;border-radius:999px;background:var(--surface-2,var(--side));color:var(--ink-2,var(--muted));border:1px solid var(--line)}",
      ".oaw-os-stage{flex:1;min-width:0;min-height:0;overflow:hidden;position:relative;display:flex;flex-direction:column;background:var(--paper,var(--bg))}",
      ".oaw-os-frame{width:100%;height:100%;flex:1;min-height:0;border:0;display:block;background:var(--paper,var(--bg))}",
      ".oaw-os-extras{padding:0 20px 36px;display:grid;gap:22px;max-width:1280px;margin:0 auto}",
      ".oaw-os-exsec{background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:14px;padding:18px 20px}",
      ".oaw-os-exhead{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}",
      ".oaw-os-exhead h3{margin:0;font-size:15.5px;font-weight:750;color:var(--ink)}",
      ".oaw-os-exhead span{font-size:12px;color:var(--muted)}",
      ".oaw-os-exgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}",
      ".oaw-os-excard{appearance:none;text-align:left;text-decoration:none;display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:11px;background:var(--surface-2,var(--side));border:1px solid var(--line);color:var(--ink);cursor:pointer;transition:border-color .12s,background .12s}",
      ".oaw-os-excard:hover{border-color:var(--accent);background:var(--surface-hover,var(--hover));text-decoration:none}",
      ".oaw-os-excard-top{display:flex;align-items:center;gap:8px;width:100%}",
      ".oaw-os-excard-top b{font-size:13.5px;font-weight:700;color:var(--ink)}",
      ".oaw-os-excard-desc{font-size:12.5px;line-height:1.45;color:var(--muted)}",
      /* OS Menubar */
      ".oaw-mb-seg{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:10px;background:var(--paper,var(--bg));border:1px solid var(--line)}",
      ".oaw-mb-seg button{appearance:none;border:0;background:transparent;color:var(--muted);padding:3px 9px;border-radius:7px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap}",
      ".oaw-mb-seg button.is-on{background:var(--accent-soft);color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}",
      ".oaw-mb-seg button.is-on.is-private{background:var(--accent-soft);color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}",
      ".oaw-mb-status{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font:650 11px var(--mono,'JetBrains Mono',monospace);background:var(--surface-2,var(--side));color:var(--ink-2,var(--muted));border:1px solid var(--line);white-space:nowrap}",
      ".oaw-mb-dot{width:7px;height:7px;border-radius:999px;background:var(--muted)}",
      ".oaw-mb-dot.is-ok{background:var(--ok,var(--accent))}",
      ".oaw-mb-dot.is-warn{background:var(--gold,var(--amber))}",
      /* Window Manager */
      ".oaw-wm{display:flex;flex-direction:column;flex:1;height:100%;min-height:0;overflow:hidden;background:var(--paper,var(--bg))}",
      ".oaw-wm-area{flex:1;min-height:0;display:grid;gap:5px;padding:4px;grid-auto-rows:minmax(0,1fr);overflow:hidden}",
      ".oaw-wm-area.c1{grid-template-columns:minmax(0,1fr)}",
      ".oaw-wm-area.c2{grid-template-columns:repeat(2,minmax(0,1fr))}",
      ".oaw-wm-area.c3{grid-template-columns:repeat(3,minmax(0,1fr))}",
      "@media(max-width:980px){.oaw-wm-area.c2,.oaw-wm-area.c3{grid-template-columns:minmax(0,1fr);grid-auto-rows:minmax(360px,auto);overflow:auto}}",
      ".oaw-wm-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--muted);font-size:13px;text-align:center}",
      ".oaw-win{display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:10px;overflow:hidden}",
      ".oaw-win[hidden]{display:none !important}",
      ".oaw-win.is-focus{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}",
      ".oaw-win-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px 4px 10px;background:var(--surface-2,var(--side));border-bottom:1px solid var(--line);cursor:default;user-select:none;flex:none}",
      ".oaw-win-title{display:flex;align-items:center;gap:7px;min-width:0;font-size:12px;font-weight:700;color:var(--ink)}",
      ".oaw-win-title span:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw-win-ctl{display:flex;align-items:center;gap:4px;flex:none}",
      ".oaw-win-ctl button{appearance:none;width:23px;height:21px;border-radius:6px;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--muted);font-size:12px;line-height:1;cursor:pointer}",
      ".oaw-win-ctl button:hover{color:var(--ink);border-color:var(--accent)}",
      ".oaw-win-ctl button.is-close:hover{color:var(--danger,var(--err));border-color:var(--danger,var(--err))}",
      ".oaw-win-body{flex:1;min-height:0;overflow:auto;position:relative;display:flex;flex-direction:column}",
      ".oaw-win-body.is-frame{overflow:hidden}",
      ".oaw-wm-dock{flex:none;display:flex;align-items:center;gap:5px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:4px 8px;background:var(--sheet,var(--surface));border-top:1px solid var(--line)}",
      ".oaw-wm-dock::-webkit-scrollbar{display:none}",
      ".oaw-wm-dock-lbl{font:700 10px var(--mono,'JetBrains Mono',monospace);text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin-right:4px;white-space:nowrap;flex:none}",
      ".oaw-wm-dockbtn{appearance:none;display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:7px;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--ink-2,var(--ink));font-size:11.5px;font-weight:650;cursor:pointer;white-space:nowrap;flex:none}",
      ".oaw-wm-dockbtn.is-on{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}",
      ".oaw-wm-dockbtn.is-min{opacity:.6;border-style:dashed}",
      /* Shared panel primitives */
      ".oaw-pane{display:flex;height:100%;min-height:320px}",
      ".oaw-pane-side{width:220px;flex:none;display:flex;flex-direction:column;border-right:1px solid var(--line);background:var(--side,var(--surface-2));min-height:0}",
      "@media(max-width:720px){.oaw-pane{flex-direction:column}.oaw-pane-side{width:100%;max-height:200px;border-right:0;border-bottom:1px solid var(--line)}}",
      ".oaw-pane-main{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}",
      ".oaw-pane-head{display:flex;align-items:center;gap:6px;padding:8px;border-bottom:1px solid var(--line)}",
      ".oaw-pane-list{flex:1;overflow:auto;padding:4px}",
      ".oaw-pane-item{appearance:none;display:block;width:100%;text-align:left;padding:7px 9px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--ink);cursor:pointer;font-size:12.5px}",
      ".oaw-pane-item:hover{background:var(--hover)}",
      ".oaw-pane-item.is-on{background:var(--active,var(--accent-soft));border-color:var(--accent)}",
      ".oaw-pane-item small{display:block;color:var(--muted);font-size:10.5px;font-family:var(--mono,'JetBrains Mono',monospace);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw-in{width:100%;background:var(--paper,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:7px 10px;font-size:12.5px;font-family:inherit}",
      ".oaw-in:focus{outline:none;border-color:var(--accent)}",
      ".oaw-ta{width:100%;flex:1;min-height:180px;resize:none;background:var(--code-bg,var(--paper));color:var(--ink);border:0;padding:12px 14px;font-family:var(--mono,'JetBrains Mono',monospace);font-size:12.5px;line-height:1.55}",
      ".oaw-ta:focus{outline:none}",
      ".oaw-md{flex:1;overflow:auto;padding:12px 16px;font-size:13.5px;line-height:1.6;color:var(--ink)}",
      ".oaw-md a{color:var(--accent)}",
      ".oaw-md pre,.oaw-md code{background:var(--code-bg,var(--paper));border-radius:6px}",
      ".oaw-note{padding:8px 12px;margin:8px;border-radius:9px;font-size:12px;line-height:1.45;background:var(--accent-soft);border:1px solid var(--line);color:var(--ink)}",
      ".oaw-note.is-warn{background:var(--gold-soft,var(--accent-soft));border-color:var(--gold-line,var(--line));color:var(--ink)}",
      ".oaw-note.is-err{background:var(--danger-soft,var(--accent-soft));border-color:var(--danger,var(--err))}",
      ".oaw-meta{font:11px var(--mono,'JetBrains Mono',monospace);color:var(--muted)}",
      /* AitherBrowser */
      ".oaw-br{display:flex;flex-direction:column;height:100%;min-height:420px;background:var(--paper,var(--bg))}",
      ".oaw-br-tabs{display:flex;align-items:center;gap:4px;padding:6px 8px 0;background:var(--side,var(--surface-2));overflow-x:auto}",
      ".oaw-br-tab{appearance:none;display:inline-flex;align-items:center;gap:6px;max-width:200px;padding:6px 10px;border-radius:8px 8px 0 0;border:1px solid var(--line);border-bottom:0;background:var(--surface-2,var(--side));color:var(--muted);font-size:11.5px;cursor:pointer;white-space:nowrap}",
      ".oaw-br-tab span:first-child{overflow:hidden;text-overflow:ellipsis}",
      ".oaw-br-tab.is-on{background:var(--sheet,var(--surface));color:var(--ink);border-color:var(--accent)}",
      ".oaw-br-tab-x{opacity:.7;padding:0 2px}",
      ".oaw-br-tab-x:hover{opacity:1;color:var(--danger,var(--err))}",
      ".oaw-br-nav{display:flex;align-items:center;gap:6px;padding:7px 8px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)}",
      ".oaw-br-nav .oaw-in{flex:1;min-width:0;font-family:var(--mono,'JetBrains Mono',monospace)}",
      "@media(max-width:760px){.oaw-mb-seg[aria-label=\"Window layout\"]{display:none}.oaw-wm{min-height:0;height:100%}.oaw-wm-area{padding:6px}.oaw-os-rail{-webkit-overflow-scrolling:touch;scrollbar-width:none}.oaw-os-rail::-webkit-scrollbar{display:none}.oaw-os-appbtn{min-height:38px}.oaw-br{min-height:320px}.oaw-br-nav{flex-wrap:wrap;gap:6px}.oaw-br-nav .oaw-in{flex:1 1 100%;order:10;min-height:40px;font-size:16px !important}.oaw-br-nav .oaw-btn{min-height:38px}.oaw-wm-dock{padding-bottom:calc(52px + env(safe-area-inset-bottom))}}",
      ".oaw-br-star.is-on{color:var(--gold,var(--amber));border-color:var(--gold-line,var(--gold))}",
      ".oaw-br-bms{display:flex;align-items:center;gap:5px;padding:5px 8px;border-bottom:1px solid var(--line);background:var(--sheet,var(--surface));overflow-x:auto;min-height:32px}",
      ".oaw-br-bm{appearance:none;display:inline-flex;align-items:center;gap:5px;max-width:180px;padding:3px 9px;border-radius:999px;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--ink-2,var(--ink));font-size:11px;cursor:pointer;white-space:nowrap}",
      ".oaw-br-bm span{overflow:hidden;text-overflow:ellipsis}",
      ".oaw-br-bm:hover{border-color:var(--accent)}",
      ".oaw-br-view{position:relative;flex:1;min-height:260px;display:flex;align-items:center;justify-content:center;background:var(--code-bg,var(--paper));overflow:hidden}",
      ".oaw-br-canvas{display:block;width:100%;height:100%;object-fit:contain;outline:none;cursor:pointer}",
      ".oaw-br-canvas:focus{box-shadow:inset 0 0 0 2px var(--accent)}",
      ".oaw-br-overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;color:var(--muted);font-size:13px;background:var(--paper,var(--bg))}",
      ".oaw-br-overlay[hidden],.oaw-br [hidden]{display:none !important}",
      ".oaw-br-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 10px;border-top:1px solid var(--line);background:var(--sheet,var(--surface));font:11px var(--mono,'JetBrains Mono',monospace);color:var(--muted)}",
      /* Chat */
      ".oaw-chat-log{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px}",
      ".oaw-chat-msg{max-width:86%;padding:9px 12px;border-radius:11px;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word;border:1px solid var(--line)}",
      ".oaw-chat-msg.is-user{align-self:flex-end;background:var(--accent-soft);color:var(--ink)}",
      ".oaw-chat-msg.is-assistant{align-self:flex-start;background:var(--surface-2,var(--side));color:var(--ink)}",
      ".oaw-chat-msg.is-sys{align-self:center;background:var(--gold-soft,var(--accent-soft));border-color:var(--gold-line,var(--line));font-size:12px}",
      ".oaw-chat-compose{display:flex;gap:6px;padding:8px;border-top:1px solid var(--line);background:var(--sheet,var(--surface))}",
      ".oaw-chat-compose textarea{flex:1;min-height:42px;max-height:140px;resize:vertical}",
      /* Vault */
      ".oaw-vault{padding:12px;display:grid;gap:12px}",
      ".oaw-vault-sec{background:var(--paper,var(--bg));border:1px solid var(--line);border-radius:10px;padding:12px}",
      ".oaw-vault-sec h4{margin:0 0 8px;font-size:13px;color:var(--ink);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}",
      ".oaw-vault-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 0;border-top:1px solid var(--line);font-size:12.5px}",
      ".oaw-vault-row:first-of-type{border-top:0}",
      ".oaw-vault-form{display:grid;grid-template-columns:120px 1fr 1fr auto;gap:6px;margin-bottom:8px}",
      "@media(max-width:820px){.oaw-vault-form{grid-template-columns:1fr}}",
      ".oaw-code{margin:6px 0 0;padding:8px 10px;border-radius:7px;background:var(--code-bg,var(--paper));border:1px solid var(--line);font:11.5px var(--mono,'JetBrains Mono',monospace);color:var(--ink);white-space:pre-wrap;word-break:break-word}",
      /* AitherNexus panel & RAG citations */
      ".oaw-nx{display:flex;flex-direction:column;height:100%;min-height:380px;background:var(--paper,var(--bg))}",
      ".oaw-nx-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 10px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)}",
      ".oaw-nx-tabs{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}",
      ".oaw-nx-tab{appearance:none;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--muted);padding:4px 10px;border-radius:7px;font-size:11.5px;font-weight:650;cursor:pointer}",
      ".oaw-nx-tab.is-on{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}",
      ".oaw-nx-body{flex:1;min-height:0;overflow:auto;padding:12px;display:grid;gap:10px;align-content:start}",
      ".oaw-nx-card{background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:10px;padding:10px 12px;display:grid;gap:6px}",
      ".oaw-nx-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}",
      ".oaw-nx-cites{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}",
      ".oaw-nx-cite{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font:650 10.5px var(--mono,'JetBrains Mono',monospace);background:var(--paper,var(--bg));color:var(--accent);border:1px solid var(--line);text-decoration:none;cursor:pointer}",
      ".oaw-nx-cite:hover{border-color:var(--accent);text-decoration:none}",
      ".oaw-rag-toggle{appearance:none;display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font:700 10.5px var(--mono,'JetBrains Mono',monospace);border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--muted);cursor:pointer}",
      ".oaw-rag-toggle.is-on{background:var(--ok-soft,var(--accent-soft));color:var(--ok,var(--accent));border-color:var(--emerald-line,var(--ok))}",
      ".oaw-chat-empty{margin:auto;max-width:460px;padding:24px 16px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--muted)}",
      ".oaw-chat-empty h4{margin:0;font-size:14px;font-weight:700;color:var(--ink)}",
      ".oaw-chat-empty p{margin:0;font-size:12px;line-height:1.45;color:var(--muted)}",
      ".oaw-chat-starters{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:4px}",
      ".oaw-chat-starter{appearance:none;border:1px solid var(--line);background:var(--sheet,var(--surface));color:var(--ink);border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".oaw-chat-starter:hover{border-color:var(--accent);background:var(--accent-soft);color:var(--accent)}",
      ".oaw-win,.oaw-nx-card,.oaw-vault-sec,.oaw-term-shell{box-shadow:inset 0 1px 0 var(--glass-rim,transparent)}",
      ".oaw-btn:focus-visible,.oaw-term-tab:focus-visible,.oaw-os-ch:focus-visible,.oaw-os-mode:focus-visible,.oaw-os-appbtn:focus-visible,.oaw-os-excard:focus-visible,.oaw-mb-seg button:focus-visible,.oaw-win-ctl button:focus-visible,.oaw-wm-dockbtn:focus-visible,.oaw-pane-item:focus-visible,.oaw-br-tab:focus-visible,.oaw-br-bm:focus-visible,.oaw-nx-tab:focus-visible,.oaw-nx-cite:focus-visible,.oaw-rag-toggle:focus-visible,.oaw-chat-starter:focus-visible,.oaw-in:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
      "@media(prefers-reduced-motion:reduce){.oaw-os-mode,.oaw-os-excard,.oaw-btn,.oaw-chat-starter{transition:none !important}}",
    ].join("\n");
    document.head.appendChild(el("style", { id: STYLE_ID, text: css }));
  }

  async function apiJson(path, opts) {
    var o = Object.assign({ credentials: "same-origin" }, opts || {});
    var method = String(o.method || "GET").toUpperCase();
    var hdrs = Object.assign({}, o.headers || {});
    if (method !== "GET" && method !== "HEAD" && !hdrs["X-OpenAW-CSRF"] && !hdrs["x-openaw-csrf"]) {
      hdrs["X-OpenAW-CSRF"] = "1";
    }
    if (o.body && !hdrs["content-type"] && !hdrs["Content-Type"]) {
      hdrs["content-type"] = "application/json";
    }
    o.headers = hdrs;
    var res = await fetch(path, o);
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.error && data.error.message) || ("HTTP " + res.status));
    return data;
  }

  function copyText(txt) {
    if (txt && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).catch(function () {});
    }
  }

  // ── 0. Shared In-Browser Remote Desktop (awbeam) & Live PTY (awsh) Bridge ───
  async function mintSession(deviceId, role) {
    var payload = role ? { role: role } : {};
    return apiJson("/api/mesh/devices/" + encodeURIComponent(deviceId) + "/session", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  function appendAnsiText(targetEl, rawChunk) {
    if (!rawChunk) return;
    // Strip OSC sequences (e.g. window titles \x1b]0;...\x07 or \x1b]...\x1b\\)
    var text = String(rawChunk)
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      .replace(/\r\n/g, "\n");
    // Handle clear screen ESC[2J
    var clearIdx = text.lastIndexOf("\x1b[2J");
    if (clearIdx >= 0) {
      targetEl.textContent = "";
      text = text.slice(clearIdx + 4);
    }
    // Strip non-SGR CSI cursor controls cleanly
    text = text.replace(/\x1b\[[0-9;?]*[A-LN-Za-z]/g, function (seq) {
      if (seq.charAt(seq.length - 1) === "m") return seq;
      return "";
    });
    // Handle carriage return line overwrites (\r not followed by \n)
    if (text.indexOf("\r") >= 0) {
      var crParts = text.split("\r");
      text = crParts[crParts.length - 1];
    }
    var frag = document.createDocumentFragment();
    var sgrRe = /\x1b\[([0-9;]*)m/g;
    var lastIdx = 0;
    var activeClasses = [];
    var match;
    while ((match = sgrRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        var seg = text.slice(lastIdx, match.index);
        if (activeClasses.length) {
          frag.appendChild(el("span", { className: activeClasses.join(" "), text: seg }));
        } else {
          frag.appendChild(document.createTextNode(seg));
        }
      }
      var codes = (match[1] || "0").split(";").map(function (c) { return parseInt(c, 10) || 0; });
      for (var i = 0; i < codes.length; i++) {
        var c = codes[i];
        if (c === 0) activeClasses = [];
        else if (c === 1) { if (activeClasses.indexOf("oaw-ansi-bold") < 0) activeClasses.push("oaw-ansi-bold"); }
        else if (c === 2) { if (activeClasses.indexOf("oaw-ansi-dim") < 0) activeClasses.push("oaw-ansi-dim"); }
        else if (c === 31 || c === 91) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-red"]);
        else if (c === 32 || c === 92) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-green"]);
        else if (c === 33 || c === 93) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-yellow"]);
        else if (c === 34 || c === 94) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-blue"]);
        else if (c === 35 || c === 95) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-magenta"]);
        else if (c === 36 || c === 96) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-cyan"]);
        else if (c === 37 || c === 97) activeClasses = activeClasses.filter(function (x) { return x.indexOf("oaw-ansi-") !== 0 || x === "oaw-ansi-bold"; }).concat(["oaw-ansi-white"]);
        else if (c === 39) activeClasses = activeClasses.filter(function (x) { return x === "oaw-ansi-bold" || x === "oaw-ansi-dim"; });
      }
      lastIdx = sgrRe.lastIndex;
    }
    if (lastIdx < text.length) {
      var tail = text.slice(lastIdx);
      if (activeClasses.length) {
        frag.appendChild(el("span", { className: activeClasses.join(" "), text: tail }));
      } else {
        frag.appendChild(document.createTextNode(tail));
      }
    }
    targetEl.appendChild(frag);
    while (targetEl.childNodes.length > 1500) {
      targetEl.removeChild(targetEl.firstChild);
    }
  }

  function mountDesktopViewer(container, device, opts) {
    if (!container || !device || !device.id) return { destroy: function () {} };
    ensureStyles();
    var o = opts || {};
    var alive = true;
    var session = null;
    var abortCtrl = null;
    var refreshTimer = null;
    var pollTimer = null;
    var fullscreen = false;
    var fitMode = "fit";
    var frameW = 1920;
    var frameH = 1080;
    var frameCount = 0;
    var fpsWindowStart = performance.now();
    var currentFps = 0;
    var lastLatencyMs = 0;
    var lastMoveSentAt = 0;
    var pointerState = { inside: false };

    var root = el("div", { className: "oaw-beam", "data-awbeam-device": device.id });
    var statusPill = el("span", { className: "oaw-pill oaw-pill-muted", text: "Minting session…" });
    var rolePill = el("span", { className: "oaw-pill oaw-pill-muted", text: "RBAC" });
    var fsBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Fullscreen" });
    var fitBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Scale: Fit" });
    var reconnectBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "↻ Reconnect" });
    var disconnectBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-danger oaw-btn-sm", text: "Disconnect" });
    var escBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Esc" });
    var superBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Super" });
    var termKeyBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Ctrl+Alt+T" });

    var hostBadge = (device.remote_url || "").replace(/^https?:\/\//i, "");
    var barLeft = el("div", { className: "oaw-beam-bar-l" }, [
      el("strong", { text: "awbeam · " + (device.display_name || device.hostname) }),
      hostBadge ? el("span", { className: "oaw-pill oaw-pill-muted", text: hostBadge }) : null,
      statusPill,
      rolePill,
    ]);
    var barRight = el("div", { className: "oaw-beam-bar-r" }, [
      escBtn,
      termKeyBtn,
      superBtn,
      fitBtn,
      o.onOpenShell ? el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-sm",
        text: "$_ Live Shell",
        onClick: function () { o.onOpenShell(device); },
      }) : null,
      fsBtn,
      reconnectBtn,
      disconnectBtn,
    ]);

    var canvas = el("canvas", {
      className: "oaw-beam-canvas",
      tabindex: "0",
      "aria-label": "Interactive Remote Desktop Canvas for " + (device.display_name || device.hostname),
    });
    var ctx2d = canvas.getContext("2d");
    var overlayMsg = el("div", { text: "Connecting to " + (hostBadge || device.hostname) + "…" });
    var overlay = el("div", { className: "oaw-beam-overlay" }, [overlayMsg]);
    var viewport = el("div", { className: "oaw-beam-viewport" }, [canvas, overlay]);
    var footLeft = el("span", { text: "Click canvas to focus keyboard & mouse · Right-click & wheel supported" });
    var footRight = el("span", { text: "HMAC-SHA256 short-lived ticket" });
    var foot = el("div", { className: "oaw-beam-foot" }, [footLeft, footRight]);

    root.appendChild(el("div", { className: "oaw-beam-bar" }, [barLeft, barRight]));
    root.appendChild(viewport);
    root.appendChild(foot);
    container.innerHTML = "";
    container.appendChild(root);

    function isViewerOnly() {
      return Boolean(session && session.role === "viewer");
    }

    function updateRoleUi() {
      var ro = isViewerOnly();
      canvas.classList.toggle("is-readonly", ro);
      escBtn.disabled = ro;
      superBtn.disabled = ro;
      termKeyBtn.disabled = ro;
      if (ro) {
        rolePill.className = "oaw-pill oaw-pill-warn";
        rolePill.textContent = "READ-ONLY VIEWER";
        footLeft.textContent = "Viewer role — input locked read-only (enforced by server & browser RBAC)";
      } else {
        rolePill.className = "oaw-pill";
        rolePill.textContent = "ROLE: " + String((session && session.role) || "operator").toUpperCase();
        footLeft.textContent = "Click canvas to capture keyboard & pointer · Right-click & scroll active";
      }
    }

    function mapCoords(ev) {
      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return { x: 0, y: 0, nx: 0, ny: 0 };
      // Account for object-fit: contain letterboxing inside canvas element
      var elemAspect = rect.width / rect.height;
      var frameAspect = (frameW || 1920) / (frameH || 1080);
      var drawW = rect.width;
      var drawH = rect.height;
      var offX = 0;
      var offY = 0;
      if (fitMode === "fit") {
        if (elemAspect > frameAspect) {
          drawW = rect.height * frameAspect;
          offX = (rect.width - drawW) / 2;
        } else {
          drawH = rect.width / frameAspect;
          offY = (rect.height - drawH) / 2;
        }
      }
      var nx = Math.max(0, Math.min(1, (ev.clientX - rect.left - offX) / (drawW || 1)));
      var ny = Math.max(0, Math.min(1, (ev.clientY - rect.top - offY) / (drawH || 1)));
      return {
        x: Math.round(nx * (frameW || 1920)),
        y: Math.round(ny * (frameH || 1080)),
        nx: Number(nx.toFixed(5)),
        ny: Number(ny.toFixed(5)),
        width: frameW || 1920,
        height: frameH || 1080,
      };
    }

    function sendInput(payload) {
      if (!alive || !session || !session.input_url || isViewerOnly()) return;
      fetch(session.input_url, {
        method: "POST",
        mode: "cors",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + session.ticket,
        },
        body: JSON.stringify(payload),
      }).catch(function () {});
    }

    function buttonName(btn) {
      if (btn === 2) return "right";
      if (btn === 1) return "middle";
      return "left";
    }

    canvas.addEventListener("pointermove", function (ev) {
      if (isViewerOnly() || !session) return;
      var now = performance.now();
      if (now - lastMoveSentAt < 40) return;
      lastMoveSentAt = now;
      var pt = mapCoords(ev);
      sendInput({ type: "move", x: pt.x, y: pt.y, nx: pt.nx, ny: pt.ny, width: pt.width, height: pt.height });
    });
    canvas.addEventListener("pointerdown", function (ev) {
      canvas.focus();
      if (isViewerOnly() || !session) return;
      ev.preventDefault();
      var pt = mapCoords(ev);
      sendInput({ type: "mousedown", button: buttonName(ev.button), x: pt.x, y: pt.y, nx: pt.nx, ny: pt.ny, width: pt.width, height: pt.height });
    });
    canvas.addEventListener("pointerup", function (ev) {
      if (isViewerOnly() || !session) return;
      ev.preventDefault();
      var pt = mapCoords(ev);
      sendInput({ type: "mouseup", button: buttonName(ev.button), x: pt.x, y: pt.y, nx: pt.nx, ny: pt.ny, width: pt.width, height: pt.height });
    });
    canvas.addEventListener("dblclick", function (ev) {
      canvas.focus();
      if (isViewerOnly() || !session) return;
      ev.preventDefault();
      var pt = mapCoords(ev);
      sendInput({ type: "dblclick", button: "left", x: pt.x, y: pt.y, nx: pt.nx, ny: pt.ny, width: pt.width, height: pt.height });
    });
    canvas.addEventListener("contextmenu", function (ev) {
      ev.preventDefault();
    });
    canvas.addEventListener("wheel", function (ev) {
      if (isViewerOnly() || !session) return;
      ev.preventDefault();
      var pt = mapCoords(ev);
      sendInput({
        type: "wheel",
        delta_x: Math.round(ev.deltaX),
        delta_y: Math.round(ev.deltaY),
        dx: Math.round(ev.deltaX),
        dy: Math.round(ev.deltaY),
        x: pt.x,
        y: pt.y,
        nx: pt.nx,
        ny: pt.ny,
      });
    }, { passive: false });
    canvas.addEventListener("keydown", function (ev) {
      if (isViewerOnly() || !session) return;
      if (ev.key === "Escape" && fullscreen) return;
      ev.preventDefault();
      var mods = [];
      if (ev.ctrlKey) mods.push("ctrl");
      if (ev.altKey) mods.push("alt");
      if (ev.shiftKey) mods.push("shift");
      if (ev.metaKey) mods.push("meta");
      if (ev.key && ev.key.length === 1 && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
        sendInput({ type: "text", text: ev.key, key: ev.key, code: ev.code });
      } else {
        sendInput({
          type: "key",
          key: ev.key,
          code: ev.code,
          mods: mods,
          ctrl: Boolean(ev.ctrlKey),
          alt: Boolean(ev.altKey),
          shift: Boolean(ev.shiftKey),
          meta: Boolean(ev.metaKey),
        });
      }
    });

    escBtn.addEventListener("click", function () { sendInput({ type: "key", key: "Escape", code: "Escape", mods: [] }); });
    superBtn.addEventListener("click", function () { sendInput({ type: "key", key: "Super", code: "MetaLeft", mods: ["meta"], meta: true }); });
    termKeyBtn.addEventListener("click", function () { sendInput({ type: "shortcut", key: "t", code: "KeyT", mods: ["ctrl", "alt"], ctrl: true, alt: true }); });
    fitBtn.addEventListener("click", function () {
      fitMode = fitMode === "fit" ? "1:1" : "fit";
      fitBtn.textContent = fitMode === "fit" ? "Scale: Fit" : "Scale: 1:1";
      canvas.style.objectFit = fitMode === "fit" ? "contain" : "none";
    });
    fsBtn.addEventListener("click", function () {
      fullscreen = !fullscreen;
      root.classList.toggle("is-fs", fullscreen);
      fsBtn.textContent = fullscreen ? "Exit Fullscreen" : "Fullscreen";
      if (fullscreen && root.requestFullscreen) {
        root.requestFullscreen().catch(function () {});
      } else if (!fullscreen && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
    });

    async function drawBlobFrame(blob) {
      if (!alive || !ctx2d) return;
      if (typeof createImageBitmap === "function") {
        var bmp = await createImageBitmap(blob);
        if (!alive) { bmp.close(); return; }
        frameW = bmp.width || frameW;
        frameH = bmp.height || frameH;
        if (canvas.width !== frameW || canvas.height !== frameH) {
          canvas.width = frameW;
          canvas.height = frameH;
        }
        ctx2d.drawImage(bmp, 0, 0);
        bmp.close();
      } else {
        var url = URL.createObjectURL(blob);
        try {
          await new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () {
              frameW = img.naturalWidth || frameW;
              frameH = img.naturalHeight || frameH;
              if (canvas.width !== frameW || canvas.height !== frameH) {
                canvas.width = frameW;
                canvas.height = frameH;
              }
              ctx2d.drawImage(img, 0, 0);
              resolve();
            };
            img.onerror = reject;
            img.src = url;
          });
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    }

    async function pollFrame() {
      if (!alive || !session) return;
      var started = performance.now();
      abortCtrl = new AbortController();
      try {
        var sep = session.frame_url.indexOf("?") >= 0 ? "&" : "?";
        var res = await fetch(session.frame_url + sep + "q=70&scale=0.5&t=" + Date.now(), {
          method: "GET",
          mode: "cors",
          cache: "no-store",
          headers: { authorization: "Bearer " + session.ticket },
          signal: abortCtrl.signal,
        });
        if (!alive) return;
        if (res.status === 401) {
          statusPill.className = "oaw-pill oaw-pill-warn";
          statusPill.textContent = "Ticket expired — renewing…";
          await connect();
          return;
        }
        if (!res.ok) throw new Error("Frame HTTP " + res.status);
        var hdrW = parseInt(res.headers.get("x-frame-width") || "0", 10);
        var hdrH = parseInt(res.headers.get("x-frame-height") || "0", 10);
        var blob = await res.blob();
        await drawBlobFrame(blob);
        if (hdrW > 0 && hdrH > 0) {
          frameW = hdrW;
          frameH = hdrH;
        }
        overlay.hidden = true;
        lastLatencyMs = Math.round(performance.now() - started);
        frameCount += 1;
        var elapsed = performance.now() - fpsWindowStart;
        if (elapsed >= 1000) {
          currentFps = Math.round((frameCount * 1000) / elapsed);
          frameCount = 0;
          fpsWindowStart = performance.now();
        }
        statusPill.className = "oaw-pill oaw-pill-ok";
        statusPill.textContent = "LIVE · " + (currentFps || 1) + " FPS · " + lastLatencyMs + "ms · " + frameW + "×" + frameH;
        pollTimer = setTimeout(pollFrame, Math.max(33, 66 - lastLatencyMs));
      } catch (err) {
        if (!alive || (err && err.name === "AbortError")) return;
        statusPill.className = "oaw-pill oaw-pill-bad";
        statusPill.textContent = "Stream paused";
        overlay.hidden = false;
        overlayMsg.textContent = "Frame stream interrupted (" + (err && err.message ? err.message : "network error") + ") — retrying…";
        pollTimer = setTimeout(pollFrame, 1500);
      }
    }

    async function connect() {
      if (!alive) return;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
      if (abortCtrl) { try { abortCtrl.abort(); } catch (_) {} abortCtrl = null; }
      overlay.hidden = false;
      overlayMsg.textContent = "Minting fail-closed HMAC session ticket for " + (device.display_name || device.hostname) + "…";
      statusPill.className = "oaw-pill oaw-pill-muted";
      statusPill.textContent = "Authenticating…";
      try {
        session = await mintSession(device.id, o.role);
        if (!alive) return;
        updateRoleUi();
        footRight.textContent = "Ticket expires " + new Date(session.expires_at).toLocaleTimeString();
        var msUntilRefresh = Math.max(60000, Date.parse(session.expires_at) - Date.now() - 120000);
        refreshTimer = setTimeout(function () {
          if (!alive) return;
          mintSession(device.id, o.role).then(function (next) {
            if (alive && next && next.ticket) {
              session = next;
              footRight.textContent = "Ticket renewed · expires " + new Date(session.expires_at).toLocaleTimeString();
            }
          }).catch(function () {});
        }, msUntilRefresh);
        pollFrame();
      } catch (err) {
        if (!alive) return;
        statusPill.className = "oaw-pill oaw-pill-bad";
        statusPill.textContent = "Auth failed";
        overlay.hidden = false;
        overlayMsg.textContent = (err && err.message) || "Unable to mint remote desktop session";
      }
    }

    function destroy() {
      alive = false;
      if (pollTimer) clearTimeout(pollTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      if (abortCtrl) { try { abortCtrl.abort(); } catch (_) {} }
      session = null;
      if (document.fullscreenElement === root && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
    }

    reconnectBtn.addEventListener("click", connect);
    disconnectBtn.addEventListener("click", function () {
      destroy();
      if (typeof o.onClose === "function") o.onClose();
      else container.innerHTML = "";
    });

    connect();
    return { destroy: destroy };
  }

  function mountLiveTerminal(container, device, opts) {
    if (!container || !device || !device.id) return { destroy: function () {} };
    ensureStyles();
    var o = opts || {};
    var alive = true;
    var session = null;
    var ws = null;
    var resizeObs = null;
    var decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;

    var root = el("div", { className: "oaw-pty", "data-awsh-device": device.id });
    var statusPill = el("span", { className: "oaw-pill oaw-pill-muted", text: "Minting PTY ticket…" });
    var rolePill = el("span", { className: "oaw-pill oaw-pill-muted", text: "RBAC" });
    var ctrlCBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Ctrl+C" });
    var clearBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Clear" });
    var reconnectBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "↻ Reconnect" });
    var disconnectBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-danger oaw-btn-sm", text: "Disconnect" });
    var screen = el("div", {
      className: "oaw-pty-screen",
      tabindex: "0",
      role: "log",
      "aria-live": "off",
      "aria-label": "Interactive PTY Terminal for " + (device.display_name || device.hostname),
    });
    var cmdInput = el("input", {
      className: "oaw-pty-input",
      placeholder: "Type a command and press Enter (or click terminal above for raw keystrokes)…",
    });
    var sendBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "Send ↵" });

    var bar = el("div", { className: "oaw-pty-bar" }, [
      el("div", { style: "display:flex;align-items:center;gap:7px;flex-wrap:wrap" }, [
        el("strong", { text: "awsh PTY · " + (device.display_name || device.hostname) }),
        statusPill,
        rolePill,
      ]),
      el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" }, [
        ctrlCBtn,
        clearBtn,
        o.onOpenDesktop ? el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm",
          text: "▶ Live Desktop",
          onClick: function () { o.onOpenDesktop(device); },
        }) : null,
        reconnectBtn,
        disconnectBtn,
      ]),
    ]);

    var inputRow = el("div", { className: "oaw-pty-inputrow" }, [cmdInput, sendBtn]);
    root.appendChild(bar);
    root.appendChild(screen);
    root.appendChild(inputRow);
    container.innerHTML = "";
    container.appendChild(root);

    function isViewerOnly() {
      return Boolean(session && session.role === "viewer");
    }

    function computeSize() {
      var rect = screen.getBoundingClientRect();
      var cols = Math.max(40, Math.min(240, Math.floor((rect.width - 28) / 7.5) || 100));
      var rows = Math.max(12, Math.min(80, Math.floor((rect.height - 24) / 18) || 28));
      return { cols: cols, rows: rows };
    }

    function sendPtyPayload(obj) {
      if (!ws || ws.readyState !== 1) return;
      if (isViewerOnly() && obj.type === "input") return;
      try { ws.send(JSON.stringify(obj)); } catch (_) {}
    }

    function sendRawInput(data) {
      if (isViewerOnly() || !data) return;
      sendPtyPayload({ type: "input", data: data });
    }

    function writeLine(txt, cls) {
      screen.appendChild(el("div", { className: cls || "oaw-ansi-dim", text: txt }));
      screen.scrollTop = screen.scrollHeight;
    }

    function updateRoleUi() {
      var ro = isViewerOnly();
      ctrlCBtn.disabled = ro;
      cmdInput.disabled = ro;
      sendBtn.disabled = ro;
      if (ro) {
        rolePill.className = "oaw-pill oaw-pill-warn";
        rolePill.textContent = "READ-ONLY VIEWER";
        cmdInput.placeholder = "Read-only viewer role — shell input disabled";
      } else {
        rolePill.className = "oaw-pill";
        rolePill.textContent = "ROLE: " + String((session && session.role) || "operator").toUpperCase();
        cmdInput.placeholder = "Type a command and press Enter (or click terminal above for raw keystrokes)…";
      }
    }

    screen.addEventListener("keydown", function (ev) {
      if (isViewerOnly() || !ws || ws.readyState !== 1) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "v") return; // allow native paste
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "c" && window.getSelection && String(window.getSelection())) return; // allow copy
      var out = "";
      if (ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.key.length === 1) {
        var code = ev.key.toUpperCase().charCodeAt(0) - 64;
        if (code >= 1 && code <= 26) out = String.fromCharCode(code);
      } else if (ev.key === "Enter") out = "\r";
      else if (ev.key === "Backspace") out = "\x7f";
      else if (ev.key === "Tab") out = "\t";
      else if (ev.key === "Escape") out = "\x1b";
      else if (ev.key === "ArrowUp") out = "\x1b[A";
      else if (ev.key === "ArrowDown") out = "\x1b[B";
      else if (ev.key === "ArrowRight") out = "\x1b[C";
      else if (ev.key === "ArrowLeft") out = "\x1b[D";
      else if (ev.key === "Home") out = "\x1b[H";
      else if (ev.key === "End") out = "\x1b[F";
      else if (ev.key === "Delete") out = "\x1b[3~";
      else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey) out = ev.key;
      if (out) {
        ev.preventDefault();
        sendRawInput(out);
      }
    });

    screen.addEventListener("paste", function (ev) {
      if (isViewerOnly()) return;
      var txt = ev.clipboardData && ev.clipboardData.getData("text");
      if (txt) {
        ev.preventDefault();
        sendRawInput(txt);
      }
    });

    function submitCmdBar() {
      if (isViewerOnly()) return;
      var val = cmdInput.value;
      cmdInput.value = "";
      sendRawInput(val + "\r");
      screen.focus();
    }
    cmdInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); submitCmdBar(); }
    });
    sendBtn.addEventListener("click", submitCmdBar);
    ctrlCBtn.addEventListener("click", function () { sendRawInput("\x03"); screen.focus(); });
    clearBtn.addEventListener("click", function () { screen.textContent = ""; });

    async function connect() {
      if (!alive) return;
      if (ws) { try { ws.close(); } catch (_) {} ws = null; }
      statusPill.className = "oaw-pill oaw-pill-muted";
      statusPill.textContent = "Authenticating…";
      writeLine("[awsh] Minting HMAC-SHA256 session ticket for " + (device.display_name || device.hostname) + "…");
      try {
        session = await mintSession(device.id, o.role);
        if (!alive) return;
        updateRoleUi();
        var szInit = computeSize();
        var sep = session.pty_ws_url.indexOf("?") >= 0 ? "&" : "?";
        var wsUrl = session.pty_ws_url + sep + "ticket=" + encodeURIComponent(session.ticket) + "&cols=" + szInit.cols + "&rows=" + szInit.rows;
        ws = new WebSocket(wsUrl);
        ws.binaryType = "arraybuffer";
        statusPill.className = "oaw-pill oaw-pill-warn";
        statusPill.textContent = "Connecting WS…";

        ws.addEventListener("open", function () {
          if (!alive) return;
          statusPill.className = "oaw-pill oaw-pill-ok";
          statusPill.textContent = "CONNECTED";
          var sz = computeSize();
          sendPtyPayload({ type: "resize", cols: sz.cols, rows: sz.rows });
          writeLine("[awsh] Connected to " + session.hostname + " (" + sz.cols + "×" + sz.rows + ") · role=" + session.role, "oaw-ansi-green");
          screen.focus();
        });
        ws.addEventListener("message", function (ev) {
          if (!alive) return;
          var raw = "";
          if (typeof ev.data === "string") raw = ev.data;
          else if (ev.data instanceof ArrayBuffer && decoder) raw = decoder.decode(new Uint8Array(ev.data), { stream: true });
          if (!raw) return;
          if (raw.charAt(0) === "{") {
            try {
              var msg = JSON.parse(raw);
              if (msg && msg.type === "ready") {
                return;
              }
              if (msg && msg.type === "pong") {
                return;
              }
              if (msg && (msg.type === "output" || msg.type === "data") && typeof msg.data === "string") {
                appendAnsiText(screen, msg.data);
                screen.scrollTop = screen.scrollHeight;
                return;
              }
              if (msg && msg.type === "error") {
                writeLine("[awsh error] " + (msg.error || msg.message || "PTY error"), "oaw-ansi-red");
                return;
              }
              if (msg && msg.type === "exit") {
                writeLine("[awsh] Shell exited (code " + (msg.code ?? 0) + ")", "oaw-ansi-yellow");
                return;
              }
            } catch (_) {}
          }
          appendAnsiText(screen, raw);
          screen.scrollTop = screen.scrollHeight;
        });
        ws.addEventListener("close", function (ev) {
          if (!alive) return;
          statusPill.className = "oaw-pill oaw-pill-muted";
          statusPill.textContent = "DISCONNECTED";
          writeLine("[awsh] Connection closed (code " + ev.code + "). Click Reconnect to resume.");
        });
        ws.addEventListener("error", function () {
          if (!alive) return;
          statusPill.className = "oaw-pill oaw-pill-bad";
          statusPill.textContent = "WS ERROR";
        });
      } catch (err) {
        if (!alive) return;
        statusPill.className = "oaw-pill oaw-pill-bad";
        statusPill.textContent = "Auth failed";
        writeLine("[awsh error] " + ((err && err.message) || "Unable to mint PTY session"), "oaw-ansi-red");
      }
    }

    if (typeof ResizeObserver !== "undefined") {
      resizeObs = new ResizeObserver(function () {
        if (!alive || !ws || ws.readyState !== 1) return;
        var sz = computeSize();
        sendPtyPayload({ type: "resize", cols: sz.cols, rows: sz.rows });
      });
      resizeObs.observe(screen);
    }

    function destroy() {
      alive = false;
      if (resizeObs) { try { resizeObs.disconnect(); } catch (_) {} resizeObs = null; }
      if (ws) { try { ws.close(); } catch (_) {} ws = null; }
      session = null;
    }

    reconnectBtn.addEventListener("click", connect);
    disconnectBtn.addEventListener("click", function () {
      destroy();
      if (typeof o.onClose === "function") o.onClose();
    });

    connect();
    return { destroy: destroy };
  }

  // ── 1. awsh Terminals Panel (__terminals__) ─────────────────────────────────
  function mountTerminals(container, slug) {
    if (!container) return;
    ensureStyles();
    var state = {
      loading: true,
      targets: [],
      tabs: [],
      activeId: null,
      harness: "aither",
      cwd: "~",
      selectedTarget: "",
      toast: "",
    };
    var activeLiveHandle = null;

    function destroyLiveHandle() {
      if (activeLiveHandle && typeof activeLiveHandle.destroy === "function") {
        activeLiveHandle.destroy();
      }
      activeLiveHandle = null;
    }

    async function loadTargets() {
      state.loading = true;
      render();
      var res = await Promise.allSettled([
        apiJson("/api/mesh/devices"),
        apiJson("/api/devices"),
        slug ? apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/overview") : Promise.resolve({ workspaces: [] }),
        apiJson("/api/my/fleet"),
      ]);
      var list = [];
      var meshOwned = res[0].status === "fulfilled" ? (res[0].value.devices || []) : [];
      var meshShared = res[0].status === "fulfilled" ? (res[0].value.shared_devices || []) : [];
      var beamDevs = res[1].status === "fulfilled" ? (res[1].value.machines || []) : [];
      var devWs = res[2].status === "fulfilled" ? (res[2].value.workspaces || []) : [];
      var fleetNodes = res[3].status === "fulfilled" ? (res[3].value.nodes || []) : [];

      function pushOrMergeMesh(d, isShared) {
        var existing = d.mesh_ip ? list.find(function (t) { return t.mesh_ip === d.mesh_ip; }) : null;
        if (existing) {
          if (!existing.device_id && d.id) existing.device_id = d.id;
          if (!existing.remote_url && d.remote_url) existing.remote_url = d.remote_url;
          return;
        }
        list.push({
          id: (isShared ? "shared:" : "mesh:") + d.id,
          device_id: d.id,
          remote_url: d.remote_url || "",
          access_role: d.access_role || "operator",
          label: (d.display_name || d.hostname) + (d.mesh_ip ? " (" + d.mesh_ip + ")" : "") + (d.remote_url ? " [Live]" : "") + (isShared ? " [Shared]" : ""),
          hostname: d.hostname,
          display_name: d.display_name || d.hostname,
          mesh_ip: d.mesh_ip || "",
          kind: isShared ? ("Shared · " + (d.access_role || "user")) : "AitherMesh",
          ssh_url: "",
        });
      }

      // Prioritize Mesh devices (owned + shared) first so devices with remote_url surface immediately
      meshOwned.forEach(function (d) { pushOrMergeMesh(d, false); });
      meshShared.forEach(function (d) { pushOrMergeMesh(d, true); });

      fleetNodes.forEach(function (fn) {
        if (fn.mesh_ip && list.some(function (t) { return t.mesh_ip === fn.mesh_ip; })) return;
        list.push({
          id: "fleet:" + fn.id,
          device_id: "",
          remote_url: "",
          label: (fn.name || fn.hostname) + (fn.mesh_ip ? " (" + fn.mesh_ip + ")" : "") + " [AitherOS Fleet]",
          hostname: fn.hostname || fn.name,
          display_name: fn.name || fn.hostname,
          mesh_ip: fn.mesh_ip || "",
          kind: "AitherOS Fleet",
          ssh_url: "",
        });
      });
      beamDevs.forEach(function (m) {
        if (m.mesh_ip && list.some(function (t) { return t.mesh_ip === m.mesh_ip; })) return;
        list.push({
          id: "beam:" + m.id,
          device_id: "",
          remote_url: "",
          label: m.machine_name + (m.mesh_ip ? " (" + m.mesh_ip + ")" : " [awbeam]"),
          hostname: m.machine_name,
          display_name: m.machine_name,
          mesh_ip: m.mesh_ip || "",
          kind: "awbeam",
          ssh_url: "",
        });
      });
      devWs.forEach(function (w) {
        list.push({
          id: "ws:" + w.id,
          device_id: "",
          remote_url: "",
          label: w.workspace_slug + " (" + w.branch + ") [AitherTunnel]",
          hostname: w.workspace_slug,
          display_name: w.workspace_slug,
          mesh_ip: "",
          kind: "AitherTunnel",
          ssh_url: w.ssh_url || w.tunnel_url || "",
        });
      });

      // Sort devices with remote_url to the top
      list.sort(function (a, b) {
        return (b.remote_url ? 1 : 0) - (a.remote_url ? 1 : 0);
      });

      state.targets = list;
      if (!state.selectedTarget && list.length) state.selectedTarget = list[0].id;
      if (!state.tabs.length) {
        spawnTab(list[0] || { id: "local", device_id: "", remote_url: "", label: "Local / Enroll a Mesh Device", hostname: "my-workstation", display_name: "my-workstation", mesh_ip: "100.64.0.10", kind: "AitherMesh", ssh_url: "" }, "aither", "~");
      }
      state.loading = false;
      render();
    }

    function spawnTab(target, harness, cwd) {
      var id = "t_" + Math.random().toString(16).slice(2, 8);
      state.tabs.push({
        id: id,
        target: target,
        harness: harness || "aither",
        cwd: cwd || "~",
        liveMode: "", // "", "pty", or "desktop"
        startedAt: new Date().toLocaleTimeString(),
      });
      state.activeId = id;
    }

    function render() {
      destroyLiveHandle();
      container.innerHTML = "";
      var root = el("div", { className: "oaw-term" });
      root.appendChild(el("div", { className: "oaw-term-head" }, [
        el("div", null, [
          el("h3", { className: "oaw-term-title", text: "awsh Interactive Terminals & Coding Harnesses" }),
          el("p", { className: "oaw-term-sub", text: "Live in-browser PTY shell & remote desktop multiplexer over fail-closed HMAC-signed a30.link bridges, with awtunnel / AitherTunnel CLI fallback." }),
        ]),
        el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "↻ Sync Targets", onClick: loadTargets }),
      ]));

      var shell = el("div", { className: "oaw-term-shell" });

      // Session tabs bar
      var bar = el("div", { className: "oaw-term-bar" }, state.tabs.map(function (t) {
        return el("button", {
          type: "button",
          className: "oaw-term-tab" + (t.id === state.activeId ? " is-on" : ""),
          onClick: function () { state.activeId = t.id; render(); },
        }, [
          (t.liveMode === "pty" ? "● " : t.liveMode === "desktop" ? "▣ " : "") + t.harness + "@" + (t.target.hostname || "node"),
          state.tabs.length > 1 ? el("span", {
            text: "×",
            onClick: function (ev) {
              ev.stopPropagation();
              state.tabs = state.tabs.filter(function (x) { return x.id !== t.id; });
              if (state.activeId === t.id && state.tabs.length) state.activeId = state.tabs[0].id;
              render();
            },
          }) : null,
        ]);
      }));
      shell.appendChild(bar);

      // Spawn toolbar
      var targetSel = el("select", { className: "oaw-term-sel" }, state.targets.length ? state.targets.map(function (t) {
        var opt = el("option", { value: t.id, text: t.label });
        if (t.id === state.selectedTarget) opt.selected = true;
        return opt;
      }) : [el("option", { value: "", text: "No enrolled devices yet (add in Mesh & Beam)" })]);
      targetSel.addEventListener("change", function () { state.selectedTarget = targetSel.value; });

      var harnessSel = el("select", { className: "oaw-term-sel" }, [
        ["aither", "Harness: aither (Local Fleet)"],
        ["bash", "Shell: bash / zsh"],
        ["awdk", "Harness: awdk"],
        ["claude", "Harness: Claude Code"],
        ["codex", "Harness: Codex CLI"],
        ["gemini", "Harness: Gemini CLI"],
      ].map(function (pair) {
        var o = el("option", { value: pair[0], text: pair[1] });
        if (pair[0] === state.harness) o.selected = true;
        return o;
      }));
      harnessSel.addEventListener("change", function () { state.harness = harnessSel.value; });

      var cwdIn = el("input", { className: "oaw-term-in", value: state.cwd, placeholder: "Working directory (~)" });
      cwdIn.addEventListener("input", function () { state.cwd = cwdIn.value; });

      shell.appendChild(el("div", { className: "oaw-term-ctl" }, [
        targetSel,
        harnessSel,
        cwdIn,
        el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-pri",
          text: "+ Open Session Tab",
          onClick: function () {
            var chosen = state.targets.find(function (t) { return t.id === state.selectedTarget; }) || {
              id: "custom",
              device_id: "",
              remote_url: "",
              label: "my-workstation (100.64.0.10)",
              hostname: "my-workstation",
              display_name: "my-workstation",
              mesh_ip: "100.64.0.10",
              kind: "AitherMesh",
              ssh_url: "",
            };
            spawnTab(chosen, state.harness, state.cwd);
            render();
          },
        }),
      ]));

      // Active terminal pane
      var active = state.tabs.find(function (t) { return t.id === state.activeId; }) || state.tabs[0];
      if (active) {
        var ip = active.target.mesh_ip || active.target.hostname;
        var hasLiveBridge = Boolean(active.target.device_id && active.target.remote_url);
        var awtunnelCmd = "awtunnel mesh connect " + ip + ":8362 --local-port 8362 && awsh spawn --harness " + active.harness + " --cwd " + active.cwd;
        var aitherTunCmd = "adk tunnel connect --host " + active.target.hostname + " --zone a30.link --harness " + active.harness;
        var sshCmd = "ssh " + (active.target.hostname || ip);

        var body = el("div", { className: "oaw-term-body" });
        var liveHost = el("div", { style: "margin-bottom:10px" });

        if (hasLiveBridge && active.liveMode === "pty") {
          body.appendChild(liveHost);
          activeLiveHandle = mountLiveTerminal(liveHost, {
            id: active.target.device_id,
            hostname: active.target.hostname,
            display_name: active.target.display_name || active.target.hostname,
            remote_url: active.target.remote_url,
          }, {
            onClose: function () { active.liveMode = ""; render(); },
            onOpenDesktop: function () { active.liveMode = "desktop"; render(); },
          });
        } else if (hasLiveBridge && active.liveMode === "desktop") {
          body.appendChild(liveHost);
          activeLiveHandle = mountDesktopViewer(liveHost, {
            id: active.target.device_id,
            hostname: active.target.hostname,
            display_name: active.target.display_name || active.target.hostname,
            remote_url: active.target.remote_url,
          }, {
            onClose: function () { active.liveMode = ""; render(); },
            onOpenShell: function () { active.liveMode = "pty"; render(); },
          });
        } else {
          body.appendChild(el("div", { className: "oaw-term-dim", text: "[awsh · " + active.target.kind + " · RBAC verified · session opened " + active.startedAt + "]" }));
          if (hasLiveBridge) {
            body.appendChild(el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:10px 0;padding:12px;border-radius:10px;background:var(--sheet,var(--surface));border:1px solid var(--accent)" }, [
              el("div", null, [
                el("div", { style: "font-weight:700;color:var(--ink)", text: "Live In-Browser Bridge Ready · " + active.target.remote_url.replace(/^https?:\/\//i, "") }),
                el("div", { className: "oaw-term-dim", text: "Click Connect Live Shell to open an interactive PTY WebSocket right in this tab, or Launch Live Desktop for the full Wayland screen canvas." }),
              ]),
              el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
                el("button", {
                  type: "button",
                  className: "oaw-btn oaw-btn-pri",
                  text: "▶ Connect Live Shell",
                  onClick: function () { active.liveMode = "pty"; render(); },
                }),
                el("button", {
                  type: "button",
                  className: "oaw-btn",
                  text: "▣ Launch Live Desktop",
                  onClick: function () { active.liveMode = "desktop"; render(); },
                }),
              ]),
            ]));
          } else {
            body.appendChild(el("div", { style: "margin:6px 0" }, [
              el("span", { className: "oaw-term-prompt", text: active.harness + "@" + active.target.hostname + ":" + active.cwd + "$ " }),
              "ready — configure a verified https://<host>.a30.link remote_url in Mesh & Beam for 1-click in-browser PTY, or use the CLI commands below:",
            ]));
          }
        }

        // Collapsible CLI fallback commands (collapsed by default when Live Bridge is active/available)
        var cliFallback = el("details", { className: "oaw-term-fallback", open: !hasLiveBridge }, [
          el("summary", null, [
            el("span", { text: "Fallback CLI commands (awtunnel WireGuard · AitherTunnel · SSH)" }),
            el("span", { className: "oaw-pill oaw-pill-muted", text: hasLiveBridge ? "Click to expand" : "CLI" }),
          ]),
          el("div", { className: "oaw-term-cmd", text: "# 1. Private WireGuard relay to awsh daemon (:8362) via awtunnel\n" + awtunnelCmd }),
          el("div", { className: "oaw-term-cmd", text: "# 2. Scoped AitherTunnel session (a30.link)\n" + aitherTunCmd }),
          el("div", { className: "oaw-term-cmd", text: "# 3. Direct Mesh SSH\n" + sshCmd }),
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:8px" }, [
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy awtunnel + awsh", onClick: function () { copyText(awtunnelCmd); state.toast = "Copied awtunnel + awsh command"; render(); } }),
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy AitherTunnel", onClick: function () { copyText(aitherTunCmd); state.toast = "Copied AitherTunnel command"; render(); } }),
            active.target.ssh_url ? el("a", { href: active.target.ssh_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-btn oaw-btn-sm", text: "Open Browser SSH ↗" }) : null,
          ]),
        ]);
        body.appendChild(cliFallback);
        shell.appendChild(body);
        shell.appendChild(el("div", { className: "oaw-term-foot" }, [
          el("span", { text: state.toast || ("Fail-closed transport: " + (hasLiveBridge ? "HMAC-signed " + active.target.remote_url + " + " : "") + "awtunnel WireGuard (:8362) · Target: " + active.target.label) }),
          el("span", { text: "Targets synced: " + state.targets.length }),
        ]));
      }

      root.appendChild(shell);
      container.appendChild(root);
    }

    loadTargets();
  }

  // ── 2. Real AitherOS Online Living Desktop (__os__) ─────────────────────────
  var _hostBridgeBound = false;
  function isTrustedHostOrigin(origin) {
    if (!origin) return false;
    return origin === "https://uprize.aitherium.com" ||
      origin === "https://aitherium.com" ||
      origin === "https://www.aitherium.com" ||
      origin === "https://app.aitherium.com" ||
      /^http:\/\/127\.0\.0\.1(?::\d+)?$/i.test(origin);
  }

  function normalizeUprizeTier(raw, fallbackMode) {
    var t = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    if (t === "homeos" || t === "home" || t === "hearth" || t === "family" || t === "personal" || t === "private") return "homeos";
    if (t === "uprizeos" || t === "uprize") return "uprizeos";
    if (t === "fairies" || t === "swarm" || t === "cluster") return "fairies";
    if (t === "aitheros" || t === "company" || t === "work") return "aitheros";
    if (t === "zen") return "zen";
    return fallbackMode === "personal" ? "homeos" : "aitheros";
  }
  function labelForUprizeTier(tier) {
    var t = normalizeUprizeTier(tier);
    if (t === "homeos") return "HomeOS";
    if (t === "uprizeos") return "UprizeOS";
    if (t === "fairies") return "FAIRIES";
    if (t === "zen") return "Zen";
    return "AitherOS";
  }
  function themeForUprizeTier(tier, docEl) {
    var t = normalizeUprizeTier(tier);
    var scheme = (docEl && (docEl.getAttribute("data-scheme") || (docEl.getAttribute("data-theme") === "light" ? "light" : ""))) || "";
    var surface = (docEl && docEl.getAttribute("data-surface")) || "";
    var accent = (docEl && docEl.getAttribute("data-accent")) || "";
    if (scheme === "light" || surface === "papyrus" || surface === "white") return "daylight";
    if (accent === "gold") return "obsidian";
    if (accent === "nixmas" || accent === "frost" || accent === "hearth" || accent === "platinum" || accent === "aither") {
      return accent;
    }
    if (t === "homeos") return "hearth";
    if (t === "uprizeos" || t === "fairies") return "aither";
    var cur = (docEl && docEl.getAttribute("data-theme")) || "";
    if (!cur || /hearth/i.test(cur) || cur === "dark" || cur === "aither") return "aither";
    return cur;
  }

  function broadcastThemeToOsFrames() {
    var docEl = typeof document !== "undefined" ? document.documentElement : null;
    var scheme = (docEl && (docEl.getAttribute("data-scheme") || (docEl.getAttribute("data-theme") === "light" ? "light" : "dark"))) || "dark";
    var surface = (docEl && docEl.getAttribute("data-surface")) || "obsidian";
    var rawAccent = (docEl && docEl.getAttribute("data-accent")) || "aither";
    var frames = typeof document !== "undefined" ? document.querySelectorAll("iframe.oaw-os-frame") : [];
    for (var i = 0; i < frames.length; i++) {
      var fr = frames[i];
      if (!fr || !fr.contentWindow) continue;
      var src = String(fr.getAttribute("src") || fr.src || "");
      if (src.indexOf("https://uprize.aitherium.com") !== 0) continue;
      var tier = normalizeUprizeTier(fr.getAttribute("data-os-tier") || "aitheros");
      var osTheme = themeForUprizeTier(tier, docEl);
      try {
        fr.contentWindow.postMessage({
          type: "openaw:theme",
          tier: tier,
          theme: osTheme,
          mode: osTheme === "daylight" ? "light" : scheme,
          surface: surface,
          accent: rawAccent,
        }, "https://uprize.aitherium.com");
      } catch (_) {}
    }
  }

  function bindAitherHostBridge() {
    if (_hostBridgeBound) return;
    _hostBridgeBound = true;
    window.addEventListener("openaw:themechange", function () { broadcastThemeToOsFrames(); });
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.documentElement) {
      try {
        var themeMo = new MutationObserver(function () { broadcastThemeToOsFrames(); });
        themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-surface", "data-accent", "data-scheme"] });
      } catch (_) {}
    }
    window.addEventListener("message", function (ev) {
      if (!ev || !ev.data || typeof ev.data !== "object") return;
      if (!isTrustedHostOrigin(ev.origin)) return;
      if (ev.data.type === "uprize:tier_changed" || ev.data.type === "uprize:tier") {
        var nextTier = normalizeUprizeTier(ev.data.tier);
        try {
          window.dispatchEvent(new CustomEvent("openaw:uprize-tier-changed", {
            detail: { tier: nextTier, source: ev.source || null }
          }));
        } catch (_) {}
        return;
      }
      if (ev.data.type === "uprize:theme" && ev.data.theme) {
        var rawTh = String(ev.data.theme).trim().toLowerCase();
        if (window.OpenAWThemes) {
          try {
            if (rawTh === "daylight" || rawTh === "light") {
              if (typeof window.OpenAWThemes.setSurface === "function") window.OpenAWThemes.setSurface("papyrus");
            } else {
              if (typeof window.OpenAWThemes.setSurface === "function") window.OpenAWThemes.setSurface("obsidian");
              var mappedAcc = rawTh === "obsidian" ? "gold" : rawTh;
              if (typeof window.OpenAWThemes.setAccent === "function") window.OpenAWThemes.setAccent(mappedAcc);
            }
          } catch (_) {}
        }
        return;
      }
      if (ev.data.type === "os-hello" || ev.data.type === "os-ready") {
        try {
          ev.source && ev.source.postMessage({
            type: "host-hello",
            protocol: "aither-host/1",
            host: "openaw",
            planes: ["workspace", "identity"],
            chrome: { taskbar: "os" },
            version: "openaw-2026.12",
          }, ev.origin);
        } catch (_) {}
        return;
      }
      if (ev.data.type === "openaw:open_workspace_tab") {
        var reqTab = String(ev.data.tab || "").trim();
        var reqTitle = typeof ev.data.title === "string" ? ev.data.title.slice(0, 120) : "";
        var reqPrompt = typeof ev.data.prompt === "string" ? ev.data.prompt.slice(0, 2000) : "";
        var ALLOWED_HOST_TABS = {
          "Workspace": 1, "Linux OS": 1, "Build": 1, "Files": 1, "Docs": 1, "Tasks": 1,
          "Artifact": 1, "Apps": 1, "OpenAWFeed": 1, "AitherOne": 1, "Blogs": 1,
          "Studio": 1, "People": 1, "Connectors": 1,
          "ws:__dev__": 1, "ws:__agents__": 1, "ws:__swarms__": 1, "ws:__docs__": 1,
          "ws:__tasks__": 1, "ws:__gidora__": 1, "ws:__crm__": 1, "ws:__room__": 1,
          "ws:__mesh__": 1, "ws:__hydra_ops__": 1, "ws:__servidora__": 1,
          "ws:__sophidora__": 1, "ws:__whisperwell__": 1, "ws:__serenehr__": 1,
          "ws:__greetwell__": 1, "ws:__datawell__": 1, "ws:__uprize_roles__": 1,
          "ws:mail": 1
        };
        if (!ALLOWED_HOST_TABS[reqTab]) return;
        if (window.OpenAW3Pane && typeof window.OpenAW3Pane.openTabById === "function") {
          window.OpenAW3Pane.openTabById(reqTab, { title: reqTitle, prompt: reqPrompt });
        } else if (window.OpenAW3Pane && typeof window.OpenAW3Pane.openTab === "function") {
          window.OpenAW3Pane.openTab(reqTab);
        }
        return;
      }
      if (ev.data.type === "openaw:workspace_fetch") {
        var fetchReqId = String(ev.data.requestId || "");
        var rawPath = typeof ev.data.path === "string" ? ev.data.path.trim() : "";
        var pathOnly = rawPath.split("?")[0].split("#")[0];
        var safePathOk = Boolean(
          rawPath &&
          rawPath.charAt(0) === "/" &&
          rawPath.indexOf("//") !== 0 &&
          rawPath.indexOf("\\") === -1 &&
          !/\.\./.test(rawPath) &&
          !/%(?:2e|2f|5c|00)/i.test(pathOnly) &&
          !/[\r\n\0]/.test(rawPath) &&
          !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPath) &&
          (
            pathOnly.indexOf("/api/projects/") === 0 ||
            pathOnly.indexOf("/api/workspaces/") === 0 ||
            pathOnly.indexOf("/api/uprize/") === 0 ||
            pathOnly === "/api/my/rooms" ||
            pathOnly.indexOf("/api/my/rooms/") === 0 ||
            pathOnly === "/api/my/fleet" ||
            pathOnly.indexOf("/api/my/fleet/") === 0 ||
            pathOnly.indexOf("/api/agent-portal/") === 0 ||
            pathOnly.indexOf("/api/store/") === 0
          )
        );
        var fetchSource = ev.source;
        var fetchOrigin = ev.origin;
        if (!fetchSource || !safePathOk) {
          try {
            fetchSource && fetchSource.postMessage({
              type: "openaw:workspace_fetch_result",
              requestId: fetchReqId,
              ok: false,
              status: 400,
              error: "Invalid workspace API path",
            }, fetchOrigin);
          } catch (_) {}
          return;
        }
        var rawMethod = String(ev.data.method || "GET").trim().toUpperCase();
        var safeMethod = (rawMethod === "GET" || rawMethod === "POST" || rawMethod === "PUT" || rawMethod === "PATCH" || rawMethod === "DELETE") ? rawMethod : "GET";
        var fetchHeaders = {};
        if (safeMethod !== "GET") {
          fetchHeaders["X-OpenAW-CSRF"] = "1";
        }
        if (ev.data.headers && typeof ev.data.headers === "object") {
          Object.keys(ev.data.headers).forEach(function (hk) {
            var low = String(hk || "").toLowerCase();
            if (low === "content-type" || low === "accept") {
              fetchHeaders[hk] = String(ev.data.headers[hk] || "");
            }
          });
        }
        var fetchOpts = { method: safeMethod, credentials: "include", headers: fetchHeaders };
        if (safeMethod !== "GET" && ev.data.body !== undefined && ev.data.body !== null) {
          if (typeof ev.data.body === "string") {
            fetchOpts.body = ev.data.body;
          } else {
            fetchOpts.body = JSON.stringify(ev.data.body);
            if (!fetchHeaders["Content-Type"] && !fetchHeaders["content-type"]) {
              fetchHeaders["Content-Type"] = "application/json";
            }
          }
        }
        (async function () {
          try {
            var fRes = await fetch(rawPath, fetchOpts);
            var parsed = null;
            var ct = String((fRes.headers && fRes.headers.get && fRes.headers.get("content-type")) || "").toLowerCase();
            if (ct.indexOf("application/json") !== -1) {
              parsed = await fRes.json().catch(function () { return null; });
            } else {
              var txt = await fRes.text().catch(function () { return ""; });
              try { parsed = JSON.parse(txt); } catch (_) { parsed = { text: txt }; }
            }
            fetchSource.postMessage({
              type: "openaw:workspace_fetch_result",
              requestId: fetchReqId,
              ok: Boolean(fRes.ok),
              status: Number(fRes.status || 0),
              data: parsed,
            }, fetchOrigin);
          } catch (fetchErr) {
            try {
              fetchSource.postMessage({
                type: "openaw:workspace_fetch_result",
                requestId: fetchReqId,
                ok: false,
                status: 0,
                error: String((fetchErr && fetchErr.message) || fetchErr || "Workspace fetch failed"),
              }, fetchOrigin);
            } catch (_) {}
          }
        })();
        return;
      }
      if (ev.data.type === "openaw:ai_generate") {
        var reqId = String(ev.data.requestId || "");
        var promptText = String(ev.data.prompt || "").trim();
        var currentSpec = ev.data.currentSpec !== undefined ? ev.data.currentSpec : null;
        var needWebSearch = ev.data.needWebSearch !== false;
        var agentMode = Boolean(ev.data.agentMode);
        var verbName = String(ev.data.verb || ev.data.mode || "").trim().toLowerCase();
        var rawTopic = String(ev.data.searchQuery || "").trim();
        var cleanTopic = (rawTopic || promptText)
          .replace(/^(?:summarize|compare|provide|give|recommend|answer|create|find|search|check)\b[^:]{0,90}:\s*/i, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 220) || promptText.slice(0, 220);
        var slugMatch = (typeof window !== "undefined" && window.location && window.location.pathname)
          ? window.location.pathname.match(/^\/(?:w|s|p|h)\/([^/?#]+)/i)
          : null;
        var wsSlug = String(ev.data.workspaceSlug || (slugMatch && slugMatch[1]) || "openaw").trim().toLowerCase();
        var replyTarget = ev.source;
        var replyOrigin = ev.origin;
        if (!replyTarget || !promptText) {
          try {
            replyTarget && replyTarget.postMessage({
              type: "openaw:ai_result",
              requestId: reqId,
              ok: false,
              error: "Missing prompt",
            }, replyOrigin);
          } catch (_) {}
          return;
        }
        (async function () {
          try {
            var wantWeb = needWebSearch || /\b(latest|today|this week|current|news|breakthrough|update|recent|price|compare|weather|stock|version|release|2025|2026|2027|search|lookup|digest|brief|headline|trending)\b/i.test(promptText);
            var isRealtimeRefusal = function (t) {
              return /\b(?:cannot|can't|unable to|don't have access to|do not have access to)\s+(?:provide|access|browse|retrieve|give)?\s*(?:real-?time|live|current|up-to-date)\b/i.test(String(t || ""));
            };
            var runLiveSearch = async function (qStr) {
              var sr = await fetch("/api/search", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                  "content-type": "application/json",
                  "x-openaw-csrf": "1",
                },
                body: JSON.stringify({ query: qStr, max_results: 6, synthesize: true }),
              }).catch(function () { return null; });
              if (sr && sr.ok) return sr.json().catch(function () { return null; });
              return null;
            };

            // Real Agent Mode: live web grounding + autonomous multi-twin A2A execution (with Deep Research fallback)
            if (agentMode) {
              var webDoc = wantWeb ? await runLiveSearch(cleanTopic) : null;
              var webSources = (webDoc && Array.isArray(webDoc.results)) ? webDoc.results : [];
              var webCtx = webSources.length
                ? ("\n\nLive verified web sources (use these for current facts and cite them):\n" + webSources.slice(0, 6).map(function (r, idx) {
                    return "[" + (idx + 1) + "] " + (r.title || r.url || "Source") + " (" + (r.url || "") + ")\n" + String(r.snippet || "").slice(0, 260);
                  }).join("\n\n"))
                : "";
              var isCodeVerb = verbName === "create" || verbName === "fix" || /\b(write|build|code|script|api|fix|debug|refactor|app)\b/i.test(promptText);
              var isResearchVerb = verbName === "news" || verbName === "research" || verbName === "shop" || verbName === "finance" || verbName === "read" || verbName === "watch" || /\b(research|compare|analyze|audit|news|headline|report|breakthrough)\b/i.test(promptText);
              var targetAgent = isCodeVerb ? "demiurge" : (isResearchVerb ? "lyra" : "aither");
              var a2aRes = await fetch("/api/workspaces/" + encodeURIComponent(wsSlug) + "/a2a/tasks", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                  "content-type": "application/json",
                  "x-openaw-csrf": "1",
                },
                body: JSON.stringify({
                  title: cleanTopic.slice(0, 150),
                  input_text: "Execute this task end-to-end with concrete, actionable findings grounded in the live sources below (hand off to a peer twin for verification when useful):\n\n" + promptText + webCtx,
                  from_agent: "homeos-agent",
                  to_agent: targetAgent,
                  auto_run: true,
                  allow_chain: true,
                  max_hops: 2,
                  post_to_feed: false,
                }),
              }).catch(function () { return null; });
              var a2aData = a2aRes ? await a2aRes.json().catch(function () { return null; }) : null;
              if (a2aRes && a2aRes.ok && a2aData && (a2aData.task || Array.isArray(a2aData.chain))) {
                var chain = Array.isArray(a2aData.chain) && a2aData.chain.length ? a2aData.chain : [a2aData.task];
                var steps = [];
                var hops = [];
                var bestBody = "";
                for (var ci = 0; ci < chain.length; ci++) {
                  var item = chain[ci] || {};
                  var who = "@" + String(item.to_agent || targetAgent).replace(/^@/, "");
                  hops.push(who);
                  var outTxt = String(item.output_text || item.result_summary || item.output || "").trim();
                  if (!outTxt && item.output_artifact && typeof item.output_artifact === "object") {
                    outTxt = String(item.output_artifact.summary || item.output_artifact.deliverable || item.output_artifact.response || "").trim();
                  }
                  steps.push({
                    hop: ci + 1,
                    agent: who,
                    status: item.status || "completed",
                    runtime: String(item.evidence || "").replace(/^a2a_live:/, "").replace(/:a2a_[a-z0-9_]+$/i, ""),
                    title: item.title || cleanTopic.slice(0, 80),
                    output: outTxt || "Completed step.",
                  });
                  if (ci === 0 && outTxt) bestBody = outTxt;
                }
                var finalAns = (!bestBody || isRealtimeRefusal(bestBody)) && webDoc && webDoc.answer
                  ? String(webDoc.answer)
                  : (bestBody || (steps[0] && steps[0].output) || "");
                replyTarget.postMessage({
                  type: "openaw:ai_result",
                  requestId: reqId,
                  ok: true,
                  agentMode: true,
                  text: finalAns,
                  answer: finalAns,
                  sources: webSources,
                  results: webSources,
                  items: webSources.slice(0, 6).map(function (r) {
                    return { title: r.title || r.url || "Source", url: r.url || "", summary: r.snippet || "" };
                  }),
                  provider: (webDoc && webDoc.provider) || "a30.sh",
                  specialists_dispatched: (webDoc && webDoc.specialists_dispatched) || [],
                  agentSteps: steps,
                  hops: hops,
                  model: "Agent Mode · w/" + wsSlug + " (" + hops.join(" -> ") + ")",
                  spec: null,
                }, replyOrigin);
                return;
              }
              // Fallback when signed out or workspace twins unavailable: real multi-source Deep Research
              var resRes = await fetch("/api/research", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                  "content-type": "application/json",
                  "x-openaw-csrf": "1",
                },
                body: JSON.stringify({ query: cleanTopic, depth: "quick" }),
              }).catch(function () { return null; });
              var resData = resRes && resRes.ok ? await resRes.json().catch(function () { return null; }) : null;
              var resAns = String((resData && (resData.answer || resData.synthesis || resData.summary || resData.report)) || (webDoc && webDoc.answer) || "").trim();
              var resSrcs = (resData && Array.isArray(resData.results) && resData.results.length)
                ? resData.results
                : ((resData && Array.isArray(resData.sources) && resData.sources.length) ? resData.sources : webSources);
              if (resAns || resSrcs.length) {
                replyTarget.postMessage({
                  type: "openaw:ai_result",
                  requestId: reqId,
                  ok: true,
                  agentMode: true,
                  text: resAns,
                  answer: resAns,
                  sources: resSrcs,
                  results: resSrcs,
                  items: resSrcs.slice(0, 6).map(function (r) {
                    return { title: r.title || r.url || "Source", url: r.url || "", summary: r.snippet || "" };
                  }),
                  agentSteps: [{
                    hop: 1,
                    agent: "@" + targetAgent,
                    status: "completed",
                    runtime: "openaw:deep-research",
                    title: cleanTopic.slice(0, 80),
                    output: resAns || ("Collected " + resSrcs.length + " live sources."),
                  }],
                  hops: ["@" + targetAgent],
                  model: "Agent Research · openAW",
                  spec: null,
                }, replyOrigin);
                return;
              }
            }

            var askPayload = {
              prompt: promptText,
              searchQuery: cleanTopic,
              workspace_slug: wsSlug,
              use_byo_connectors: true,
              currentSpec: currentSpec,
              needWebSearch: wantWeb,
            };
            var askRes = await fetch("/api/ask", {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "content-type": "application/json",
                "x-openaw-csrf": "1",
              },
              body: JSON.stringify(askPayload),
            });
            var data = await askRes.json().catch(function () { return null; });
            var askText = String((data && (data.text || data.answer)) || "").trim();
            var askSources = (data && Array.isArray(data.sources)) ? data.sources : [];
            if (!askRes.ok || !data || data.ok === false || (wantWeb && (askSources.length === 0 || isRealtimeRefusal(askText)))) {
              var fallbackSearch = wantWeb ? await runLiveSearch(cleanTopic) : null;
              if (fallbackSearch && (fallbackSearch.answer || (fallbackSearch.results && fallbackSearch.results.length))) {
                var fbAns = String(fallbackSearch.answer || (!isRealtimeRefusal(askText) ? askText : "") || "").trim();
                var fbSrcs = Array.isArray(fallbackSearch.results) ? fallbackSearch.results : [];
                replyTarget.postMessage({
                  type: "openaw:ai_result",
                  requestId: reqId,
                  ok: true,
                  text: fbAns,
                  answer: fbAns,
                  sources: fbSrcs,
                  results: fbSrcs,
                  items: fbSrcs.slice(0, 6).map(function (r) {
                    return { title: r.title || r.url || "Source", url: r.url || "", summary: r.snippet || "" };
                  }),
                  provider: fallbackSearch.provider || "a30.sh",
                  specialists_dispatched: fallbackSearch.specialists_dispatched || [],
                  model: fallbackSearch.engine || "a30.sh",
                  spec: null,
                }, replyOrigin);
                return;
              }
              if (!askRes.ok || !data || data.ok === false) {
                replyTarget.postMessage({
                  type: "openaw:ai_result",
                  requestId: reqId,
                  ok: false,
                  error: (data && data.error && data.error.message) || ("openAW AI HTTP " + askRes.status),
                }, replyOrigin);
                return;
              }
            }
            replyTarget.postMessage({
              type: "openaw:ai_result",
              requestId: reqId,
              ok: true,
              text: askText,
              answer: askText,
              sources: askSources,
              results: askSources,
              items: Array.isArray(data.items) ? data.items : [],
              model: data.engine || "openAW",
              spec: data.spec !== undefined ? data.spec : null,
            }, replyOrigin);
          } catch (err) {
            try {
              replyTarget.postMessage({
                type: "openaw:ai_result",
                requestId: reqId,
                ok: false,
                error: (err && err.message) ? err.message : "openAW AI bridge failed",
              }, replyOrigin);
            } catch (_) {}
          }
        })();
      }
    });
  }

  function mountDesktopOS(container, slug, opts) {
    if (!container) return;
    ensureStyles();
    bindAitherHostBridge();
    var o = opts || {};
    var CHANNELS = [
      ["welcome", "Desktop"],
      ["people", "Commons"],
      ["mind", "Mind"],
      ["build", "Build"],
      ["explore", "Explore"],
      ["stack", "Stack"],
      ["world", "Elysium"],
    ];
    var CORE_APPS = [
      { id: "desktop", icon: "⊞", label: "Living Desktop", badge: "OS", tone: "t-pri" },
      { id: "mail", icon: "✉", label: "AitherMail", badge: "Mail", tone: "t-info" },
      { id: "studio", icon: "✦", label: "AitherStudio", badge: "Studio", tone: "t-sec" },
      { id: "one", icon: "◧", label: "AitherOne", badge: "Office", tone: "t-pri" },
      { id: "strata", icon: "▤", label: "AitherStrata", badge: "Files", tone: "t-gold" },
      { id: "agents", icon: "◎", label: "Agents & MCP", tone: "t-ok" },
      { id: "swarms", icon: "⚡", label: "Swarms & Compute", tone: "t-gold" },
      { id: "workloads", icon: "⚙", label: "Workloads & Routines", badge: "Ops", tone: "t-gold" },
      { id: "dev", icon: "⌘", label: "Dev & Repos", tone: "t-sec" },
    ];
    // App-gated Workspace apps: appear in "Installed in s/<slug>" when installed, or 1-click installable via Gate Card / Apps & Store
    var GATED_APPS = [
      {
        id: "mesh",
        storeSlugs: ["mesh-beam"],
        icon: "◈",
        label: "Mesh & Beam",
        priceLabel: "Free",
        free: true,
        summary: "Multi-plane Sovereign Mesh, stateful One-Way Trust (nftables + Split-DNS + kill-switch), repeatable customer provisioning, awbeam 4K remote desktop & awtunnel.",
      },
      {
        id: "terminals",
        storeSlugs: ["awsh"],
        icon: "$_",
        label: "awsh Terminals",
        priceLabel: "Free",
        free: true,
        summary: "Multi-tab shell & coding harness multiplexer over authorized AitherMesh, awbeam, and AitherTunnel (a30.link) devices.",
      },
      {
        id: "room",
        storeSlugs: ["aitheros-online", "company-rooms", "xr-whiteboard", "virtual-stage"],
        icon: "▷",
        label: "Company Room",
        priceLabel: "Free",
        free: true,
        summary: "Webcam + 3D Avatar meeting rooms, 2D XR Floating Whiteboard (awbeam), Calendar & Messenger invites, and awseal/awdit governance.",
      },
      {
        id: "gtm",
        storeSlugs: ["gtm-revops", "business-desk", "salescompel", "salescompel-crm"],
        icon: "↗",
        label: "SalesCompel CRM & GTM",
        priceLabel: "Free",
        free: true,
        summary: "Headless GTM, SalesCompel CRM (deals, contacts, outreach), eSign, and revenue operations running live inside this Workspace.",
      },
    ];
    var COMPANY_ONLY_APPS = { room: 1, workloads: 1, gtm: 1, dev: 1 };
    var MODE_KEY = "oaw-os-mode-v1";
    var TIER_KEY = "oaw-os-tier-v1";
    var savedMode = "";
    var savedTier = "";
    var urlTierParam = "";
    try { savedMode = (window.localStorage && window.localStorage.getItem(MODE_KEY)) || ""; } catch (_) {}
    try { savedTier = (window.localStorage && window.localStorage.getItem(TIER_KEY)) || ""; } catch (_) {}
    try {
      var uqs = new URLSearchParams((window.location && window.location.search) || "");
      urlTierParam = String(uqs.get("os") || uqs.get("tier") || "").trim();
    } catch (_) {}
    var isHomeWorkspace = (String(o.workspaceKind || "").toLowerCase() === "family" ||
      String(o.workspaceKind || "").toLowerCase() === "home" ||
      String(o.workspaceKind || "").toLowerCase() === "homeos" ||
      o.entityPrefix === "h" ||
      String(o.wsTag || "").toLowerCase().indexOf("h/") === 0);
    var initialMode = isHomeWorkspace
      ? "personal"
      : ((urlTierParam && /homeos|home|personal|private/i.test(urlTierParam))
        ? "personal"
        : (o.initialApp && COMPANY_ONLY_APPS[o.initialApp]
            ? "company"
            : (o.initialMode === "company" || o.initialMode === "personal" ? o.initialMode : (savedMode === "personal" ? "personal" : "company"))));
    var COMPANY_WORK_SLUGS = { occupysaas: 1, garg: 1, "garg-ops": 1, salescompel: 1, servidora: 1, sophidora: 1, whisperwell: 1, serenehr: 1, zeroauthy: 1 };
    function defaultTierForWorkspace(wsSlug, modeFallback) {
      var slLow = String(wsSlug || "").toLowerCase();
      var kindLow = String(o.workspaceKind || "").toLowerCase();
      var tagLow = String(o.wsTag || "").toLowerCase();
      if (isHomeWorkspace || kindLow === "family" || kindLow === "home" || kindLow === "homeos" || o.entityPrefix === "h" || tagLow.indexOf("h/") === 0) {
        return "homeos";
      }
      try {
        var perWs = (window.localStorage && slLow) ? window.localStorage.getItem("openaw.os_tier." + slLow) : "";
        if (perWs) return normalizeUprizeTier(perWs, modeFallback);
      } catch (_) {}
      if (modeFallback === "personal") return "homeos";
      if (COMPANY_WORK_SLUGS[slLow] || kindLow === "company" || (o.workspaceVisibility === "private" && kindLow === "team")) {
        return "uprizeos";
      }
      if (!slLow || slLow === "openaw" || slLow === "home" || slLow === "homeos") {
        return "homeos";
      }
      return "aitheros";
    }
    var explicitTier = o.initialTier || (isHomeWorkspace ? "homeos" : "") || urlTierParam;
    var initialTier = explicitTier
      ? normalizeUprizeTier(explicitTier, initialMode)
      : (savedTier && initialMode === "personal" && savedTier === "homeos"
          ? "homeos"
          : defaultTierForWorkspace(slug || "openaw", initialMode));
    var initNarrow = Boolean(o.embedded) || (container.clientWidth > 0 && container.clientWidth < 880) || (typeof window !== "undefined" && window.innerWidth < 1100);
    var reqApp = o.initialApp || "workstation";
    var initWin = o.initialWindow || "";
    if (reqApp === "desktop" || reqApp === "awnix_linux" || reqApp === "awnix") {
      reqApp = "workstation";
      if (!initWin) initWin = "awnix";
    } else if (WS_WINDOW_DEFS[reqApp]) {
      initWin = reqApp;
      reqApp = "workstation";
    }
    var state = {
      activeSlug: slug || "openaw",
      projectName: o.projectName || slug || "openaw",
      signedIn: Boolean(o.signedIn),
      activeApp: reqApp,
      mode: initialTier === "homeos" ? "personal" : "company",
      osTier: initialTier,
      meshStats: null,
      launchOsApp: "",
      pendingWindow: initWin ? { kind: initWin, extra: null } : null,
      wsLayout: initNarrow ? "1up" : "split",
      narrow: initNarrow,
      userToggledRail: false,
      channel: "welcome",
      fullscreen: false,
      loadingApps: true,
      installingSlug: "",
      railCollapsed: true,
      projects: [],
      installedStoreApps: [],
      installedSlugs: {},
      workspaceApps: [],
      storeCatalogCount: 16,
      hasRooms: false,
      remoteDevices: [],
      activeRemoteDevice: null,
      activeRemoteKind: "desktop",
    };
    var osRemoteHandle = null;
    var wsHandle = null;
    function destroyOsRemoteHandle() {
      if (osRemoteHandle && typeof osRemoteHandle.destroy === "function") {
        osRemoteHandle.destroy();
      }
      osRemoteHandle = null;
      if (wsHandle && typeof wsHandle.destroy === "function") {
        wsHandle.destroy();
      }
      wsHandle = null;
    }

    function setMode(m) {
      if (m !== "personal" && m !== "company") return;
      if (state.mode === m) return;
      state.mode = m;
      try { if (window.localStorage) window.localStorage.setItem(MODE_KEY, m); } catch (_) {}
      if (m === "personal" && COMPANY_ONLY_APPS[state.activeApp]) state.activeApp = "workstation";
      renderTopbar();
      renderRail();
      mountActiveApp();
    }

    function openWorkstationWindow(kind, extra) {
      state.railCollapsed = true;
      if (state.activeApp === "workstation" && wsHandle) {
        wsHandle.openWindow(kind, extra);
        renderTopbar();
        renderRail();
        return;
      }
      state.pendingWindow = { kind: kind, extra: extra || null };
      openApp("workstation");
    }

    var WORLD_ORG_SLUGS = { aitherium: 1, openaw: 1, occupysaas: 1, eusyra: 1, aionyn: 1, wesyn: 1, garg: 1, "garg-ops": 1, aitherzero: 1, "aitherium-foundation": 1 };
    function entityPrefixOf(p) {
      if (!p) return "s";
      var wl = (p.world_link && typeof p.world_link === "object") ? p.world_link : {};
      var exp = String(wl.entity_kind || wl.kind || p.entity_kind || "").toLowerCase();
      if (exp === "world" || exp === "org" || exp === "company" || exp === "tenant") return "w";
      if (exp === "home" || exp === "homeos" || exp === "family" || exp === "personal") return "h";
      if (exp === "project" || exp === "repo" || exp === "product") return "p";
      if (exp === "space" || exp === "team") return "s";
      var gk = String(p.group_kind || "").toLowerCase();
      if (gk === "family" || gk === "home" || gk === "homeos" || gk === "personal") return "h";
      if (gk === "org" || gk === "world" || gk === "company" || gk === "tenant") return "w";
      if (gk === "project") return "p";
      var sl = String(p.slug || p.name || "").toLowerCase();
      if (wl.is_org || WORLD_ORG_SLUGS[sl]) return "w";
      if (p.parent_slug || (p.repo && String(p.repo).trim() && !WORLD_ORG_SLUGS[sl])) return "p";
      return "s";
    }
    function curEntityTag() {
      var cur = state.projects.find(function (p) { return String(p.slug || p.name || "").toLowerCase() === String(state.activeSlug || "").toLowerCase(); });
      return entityPrefixOf(cur || { slug: state.activeSlug }) + "/" + state.activeSlug;
    }

    function osSurfacePathForTier(tier) {
      var t = normalizeUprizeTier(tier);
      return (t === "homeos" || t === "aitheros") ? "/hearth/" : "/";
    }

    function buildOsUrl() {
      var qs = new URLSearchParams();
      var docEl = typeof document !== "undefined" ? document.documentElement : null;
      var activeTier = normalizeUprizeTier(state.osTier, state.mode);
      var osTheme = themeForUprizeTier(activeTier, docEl);
      var accent = (docEl && docEl.getAttribute("data-accent")) || "aither";
      var osAccent = osTheme === "hearth" ? "hearth" : (accent === "hearth" ? "aither" : accent);
      if (activeTier === "homeos") {
        qs.set("shell", "hearth");
        qs.set("embed", "1");
        if (o.embedded !== false) { qs.set("hide_prompt", "1"); qs.set("no_ask", "1"); }
        if (state.activeSlug) {
          qs.set("workspace", state.activeSlug);
          qs.set("home", state.activeSlug);
        }
        if (state.projectName) qs.set("home_name", state.projectName);
        if (state.launchOsApp) qs.set("app", state.launchOsApp);
        return "https://uprize.aitherium.com/hearth/?" + qs.toString();
      }
      if (activeTier === "aitheros") {
        qs.set("shell", "aitheros");
        qs.set("embed", "1");
        if (o.embedded !== false) { qs.set("hide_prompt", "1"); qs.set("no_ask", "1"); }
        if (state.activeSlug) qs.set("workspace", state.activeSlug);
        if (state.launchOsApp) qs.set("app", state.launchOsApp);
        return "https://uprize.aitherium.com/hearth/?" + qs.toString();
      }
      qs.set("tier", activeTier);
      qs.set("theme", osTheme);
      if (state.activeSlug) {
        qs.set("workspace", state.activeSlug);
        qs.set("project", state.activeSlug);
      }
      qs.set("mode", "company");
      if (state.launchOsApp) qs.set("app", state.launchOsApp);
      qs.set("accent", osAccent);
      qs.set("embed", "1");
      if (o.embedded !== false) { qs.set("hide_prompt", "1"); qs.set("no_ask", "1"); }
      return "https://uprize.aitherium.com/?" + qs.toString();
    }

    function isGatedInstalled(g) {
      if (!g || !g.storeSlugs) return true;
      for (var i = 0; i < g.storeSlugs.length; i++) {
        if (state.installedSlugs[g.storeSlugs[i]]) return true;
      }
      // Keep Company Room open automatically if this workspace already has live rooms
      if (g.id === "room" && state.hasRooms) return true;
      return false;
    }

    async function loadWorkspaceData() {
      var signedIn = Boolean(state.signedIn);
      var res = await Promise.allSettled([
        apiJson("/api/projects"),
        signedIn ? apiJson("/api/store/installed?workspace_id=" + encodeURIComponent(state.activeSlug)) : Promise.resolve({ installs: [] }),
        signedIn ? apiJson("/api/projects/" + encodeURIComponent(state.activeSlug) + "/apps") : Promise.resolve({ apps: [] }),
        signedIn ? apiJson("/api/workspaces/" + encodeURIComponent(state.activeSlug) + "/rooms") : Promise.resolve({ rooms: [] }),
        apiJson("/api/store/apps"),
        signedIn ? apiJson("/api/mesh/devices?sync=0") : Promise.resolve({ devices: [], shared_devices: [] }),
        signedIn ? apiJson("/api/my/fleet") : Promise.resolve({ nodes: [] }),
      ]);
      var slugSet = {};
      if (res[0].status === "fulfilled" && Array.isArray(res[0].value.projects)) state.projects = res[0].value.projects;
      if (res[1].status === "fulfilled" && Array.isArray(res[1].value.installs)) {
        state.installedStoreApps = res[1].value.installs;
        state.installedStoreApps.forEach(function (ins) {
          if (ins && ins.app_slug && ins.status !== "removed" && ins.status !== "cancelled") {
            slugSet[String(ins.app_slug).toLowerCase()] = true;
          }
        });
      }
      if (res[2].status === "fulfilled") {
        state.workspaceApps = Array.isArray(res[2].value.apps) ? res[2].value.apps : [];
        (res[2].value.installed_store_slugs || []).forEach(function (sl) { slugSet[String(sl || "").toLowerCase()] = true; });
        state.workspaceApps.forEach(function (wa) { if (wa && wa.slug) slugSet[String(wa.slug).toLowerCase()] = true; });
      }
      if (res[3].status === "fulfilled" && Array.isArray(res[3].value.rooms)) {
        state.hasRooms = res[3].value.rooms.length > 0;
      }
      if (res[4].status === "fulfilled" && Array.isArray(res[4].value.apps)) {
        state.storeCatalogCount = res[4].value.apps.length;
      }
      if (res[5].status === "fulfilled") {
        var allMesh = [].concat(res[5].value.devices || [], res[5].value.shared_devices || []);
        var seenRemote = {};
        var activeSlugLow = String(state.activeSlug || "").toLowerCase();
        var isGargSpace = activeSlugLow.indexOf("garg") === 0;
        state.remoteDevices = allMesh.filter(function (d) {
          if (!d || !d.id || !d.remote_url || seenRemote[d.id]) return false;
          var h = String(d.hostname || d.display_name || "").toLowerCase();
          var isGargBox = h.indexOf("garg") === 0 || h.indexOf("-garg") >= 0;
          if (isGargSpace ? !isGargBox : isGargBox) return false;
          seenRemote[d.id] = true;
          return true;
        });
        var owned = res[5].value.devices || [];
        state.meshStats = {
          total: owned.length,
          online: owned.filter(function (d) { return d.status === "online"; }).length,
          live: state.remoteDevices.length,
          gpu: "",
        };
      }
      if (res[6] && res[6].status === "fulfilled") {
        var nodes = res[6].value.nodes || [];
        var gpuNode = nodes.find(function (n) { return n && (n.gpu || n.gpu_name) && String(n.status || "online").toLowerCase() !== "offline"; });
        if (!state.meshStats) state.meshStats = { total: 0, online: 0, live: 0, gpu: "" };
        if (gpuNode) state.meshStats.gpu = String(gpuNode.gpu || gpuNode.gpu_name);
      }
      state.installedSlugs = slugSet;
      state.loadingApps = false;
      renderTopbar();
      renderRail();
      if (state.activeApp === "desktop" || GATED_APPS.some(function (g) { return g.id === state.activeApp; })) {
        mountActiveApp();
      }
    }

    if (o.embedded !== false && !o.legacyWorkstation) {
      var embRoot = el("div", { className: "oaw-os is-embedded" });
      var embBar = el("div", { className: "oaw-os-topbar", style: "padding:4px 8px;gap:6px;flex-wrap:nowrap;overflow:hidden" });
      var embStage = el("div", { className: "oaw-os-stage" });
      embRoot.appendChild(embBar);
      embRoot.appendChild(embStage);
      container.innerHTML = "";
      container.appendChild(embRoot);

      var embView = (o.initialApp === "awnix" || o.initialApp === "awnix_linux") ? "awnix" : "aitheros";
      var embOsFrame = null;
      var embLinuxFrame = null;

      function syncUprizeFrameState(frameEl) {
        if (!frameEl || !frameEl.contentWindow) return;
        var docEl = typeof document !== "undefined" ? document.documentElement : null;
        var activeTier = normalizeUprizeTier(state.osTier, state.mode);
        var osTheme = themeForUprizeTier(activeTier, docEl);
        var scheme = (docEl && (docEl.getAttribute("data-scheme") || (docEl.getAttribute("data-theme") === "light" ? "light" : "dark"))) || "dark";
        var surface = (docEl && docEl.getAttribute("data-surface")) || "obsidian";
        var rawAccent = (docEl && docEl.getAttribute("data-accent")) || "aither";
        var osAccent = osTheme === "hearth" ? "hearth" : (rawAccent === "hearth" ? "aither" : rawAccent);
        frameEl.setAttribute("data-os-tier", activeTier);
        try {
          frameEl.contentWindow.postMessage({
            type: "openaw:tier",
            tier: activeTier,
            shell: activeTier === "homeos" ? "hearth" : activeTier === "aitheros" ? "aitheros" : activeTier,
            mode: activeTier === "homeos" ? "personal" : "company",
            workspace: state.activeSlug || "openaw"
          }, "https://uprize.aitherium.com");
          frameEl.contentWindow.postMessage({
            type: "openaw:theme",
            tier: activeTier,
            theme: osTheme,
            mode: osTheme === "hearth" ? "dark" : scheme,
            surface: osTheme === "hearth" ? "obsidian" : surface,
            accent: osAccent
          }, "https://uprize.aitherium.com");
          frameEl.contentWindow.postMessage({
            type: "openaw:embed_config",
            hidePrompt: true,
            hostHasAskBar: true
          }, "https://uprize.aitherium.com");
        } catch (_) {}
      }

      function onTierChangedEv(cev) {
        var det = cev && cev.detail;
        if (!det || !det.tier) return;
        if (det.source && embOsFrame && embOsFrame.contentWindow && det.source !== embOsFrame.contentWindow) return;
        if (Date.now() - (state.lastUserTierSwitchAt || 0) < 1500) return;
        var nextTier = normalizeUprizeTier(det.tier, state.mode);
        if (state.osTier === nextTier) return;
        state.osTier = nextTier;
        state.mode = nextTier === "homeos" ? "personal" : "company";
        try { if (window.localStorage) window.localStorage.setItem(MODE_KEY, state.mode); } catch (_) {}
        try { if (window.localStorage) window.localStorage.setItem(TIER_KEY, nextTier); } catch (_) {}
        if (embOsFrame) embOsFrame.setAttribute("data-os-tier", nextTier);
        renderEmbBar();
      }
      if (typeof window !== "undefined") {
        window.addEventListener("openaw:uprize-tier-changed", onTierChangedEv);
      }

      function ensureEmbFrames() {
        var activeTierNow = normalizeUprizeTier(state.osTier, state.mode);
        var curSurface = osSurfacePathForTier(activeTierNow);
        var osUrl = buildOsUrl();
        var curWsKey = String(state.activeSlug || "openaw");
        var didNavigate = false;
        if (!embOsFrame) {
          var osFrameAttrs = {
            className: "oaw-os-frame",
            style: "flex:1;width:100%;height:100%;min-height:0;border:0;background:var(--paper,var(--bg))",
            title: "AitherOS Living Desktop",
            src: osUrl,
            allow: (window.OpenAWSharedEngine && typeof window.OpenAWSharedEngine.buildOsIframeAllow === "function")
              ? window.OpenAWSharedEngine.buildOsIframeAllow()
              : "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen; cross-origin-isolated",
            referrerpolicy: "strict-origin-when-cross-origin",
            credentialless: "",
          };
          embOsFrame = el("iframe", osFrameAttrs);
          embOsFrame.setAttribute("data-os-ws", curWsKey);
          embOsFrame.setAttribute("data-os-surface", curSurface);
          embOsFrame.setAttribute("data-src", osUrl);
          embOsFrame.addEventListener("load", function () { syncUprizeFrameState(embOsFrame); });
          embStage.appendChild(embOsFrame);
          didNavigate = true;
        } else if (embOsFrame.getAttribute("data-os-ws") !== curWsKey || embOsFrame.getAttribute("data-os-surface") !== curSurface) {
          embOsFrame.setAttribute("data-os-ws", curWsKey);
          embOsFrame.setAttribute("data-os-surface", curSurface);
          embOsFrame.setAttribute("data-src", osUrl);
          embOsFrame.src = osUrl;
          didNavigate = true;
        }
        if (!didNavigate) syncUprizeFrameState(embOsFrame);

        if (embView === "awnix" && !embLinuxFrame) {
          var linuxUrl = "/linux?workspace=" + encodeURIComponent(state.activeSlug || "openaw") + "&embed=desktop";
          embLinuxFrame = el("iframe", {
            className: "oaw-os-frame oaw-awnix-frame",
            style: "flex:1;width:100%;height:100%;min-height:0;border:0;background:var(--paper,var(--bg))",
            title: "awnix Linux 7 + awzeal",
            src: linuxUrl,
            allow: "cross-origin-isolated; clipboard-read; clipboard-write; fullscreen",
            referrerpolicy: "strict-origin-when-cross-origin",
          });
          embStage.appendChild(embLinuxFrame);
        }
        if (embOsFrame) embOsFrame.style.display = embView === "aitheros" ? "block" : "none";
        if (embLinuxFrame) embLinuxFrame.style.display = embView === "awnix" ? "block" : "none";
      }

      function selectOsTier(nextTier) {
        var t = normalizeUprizeTier(nextTier, state.mode);
        var cur = normalizeUprizeTier(state.osTier, state.mode);
        state.lastUserTierSwitchAt = Date.now();
        if (cur === t && embView === "aitheros" && embOsFrame) return;
        state.osTier = t;
        state.mode = t === "homeos" ? "personal" : "company";
        embView = "aitheros";
        try { if (window.localStorage) window.localStorage.setItem(MODE_KEY, state.mode); } catch (_) {}
        try { if (window.localStorage) window.localStorage.setItem(TIER_KEY, t); } catch (_) {}
        renderEmbBar();
        ensureEmbFrames();
      }

      function renderEmbBar() {
        embBar.innerHTML = "";
        var curTier = normalizeUprizeTier(state.osTier, state.mode);
        var etag = curEntityTag();
        var sTag = etag;
        embBar.appendChild(el("div", { style: "display:flex;align-items:center;gap:5px;min-width:0;max-width:68%;flex:0 1 auto;overflow:hidden" }, [
          el("div", { className: "oaw-mb-seg", role: "tablist", "aria-label": "OS tier switcher", style: "flex:none" }, [
            el("button", {
              type: "button",
              role: "tab",
              "aria-selected": curTier === "homeos" ? "true" : "false",
              className: "is-private" + (curTier === "homeos" ? " is-on" : ""),
              text: "Home",
              title: "HomeOS · AI Search That Shows Its Sources (a30.sh) · Hearth · Android · Headscale Mesh · AW Stack",
              style: "padding:3px 7px;flex:none",
              onClick: function () { selectOsTier("homeos"); },
            }),
            el("button", {
              type: "button",
              role: "tab",
              "aria-selected": curTier === "aitheros" ? "true" : "false",
              className: curTier === "aitheros" ? "is-on" : "",
              text: "Dev",
              title: "AitherOS · Built around OpenCopilot + openAW + a30.sh (" + etag + ")",
              style: "padding:3px 7px;flex:none",
              onClick: function () { selectOsTier("aitheros"); },
            }),
            el("button", {
              type: "button",
              role: "tab",
              "aria-selected": curTier === "uprizeos" ? "true" : "false",
              className: curTier === "uprizeos" ? "is-on" : "",
              text: "Work",
              title: "UprizeOS · A2A for 10-Headed Hydra Business Suite (OpenCopilot + a30.sh · " + etag + ")",
              style: "padding:3px 7px;flex:none",
              onClick: function () { selectOsTier("uprizeos"); },
            }),
            el("button", {
              type: "button",
              role: "tab",
              "aria-selected": curTier === "fairies" ? "true" : "false",
              className: curTier === "fairies" ? "is-on" : "",
              text: "FAIRIES",
              title: "FAIRIES · Tier 4 Spatial OS (1M particles + Planet Earth + a30.sh)",
              style: "padding:3px 7px;flex:none",
              onClick: function () { selectOsTier("fairies"); },
            }),
          ]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm",
            text: sTag,
            title: "Open " + sTag + " Space Feed & channels in main pane (" + etag + ")",
            style: "flex:0 1 auto;max-width:116px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 7px;font-size:11px;font-family:var(--mono,'JetBrains Mono',monospace)",
            onClick: function () {
              if (typeof o.onOpenSpaceFeed === "function") o.onOpenSpaceFeed(state.activeSlug);
            },
          }),
        ]));
        embBar.appendChild(el("div", { style: "display:flex;align-items:center;gap:5px;flex:none;margin-left:auto" }, [
          el("div", { className: "oaw-mb-seg", role: "tablist", "aria-label": "OS view", style: "flex:none" }, [
            el("button", {
              type: "button",
              role: "tab",
              "aria-selected": embView === "aitheros" ? "true" : "false",
              className: embView === "aitheros" ? "is-on" : "",
              text: labelForUprizeTier(state.osTier || (state.mode === "personal" ? "homeos" : "aitheros")),
              style: "padding:3px 8px",
              onClick: function () { embView = "aitheros"; renderEmbBar(); ensureEmbFrames(); },
            }),
            el("button", {
              type: "button",
              role: "tab",
              "aria-selected": embView === "awnix" ? "true" : "false",
              className: embView === "awnix" ? "is-on" : "",
              text: ">_ awnix",
              style: "padding:3px 8px",
              onClick: function () { embView = "awnix"; renderEmbBar(); ensureEmbFrames(); },
            }),
          ]),
          el("a", {
            className: "oaw-btn oaw-btn-sm",
            href: embView === "awnix" ? ("/linux?workspace=" + encodeURIComponent(state.activeSlug || "openaw")) : buildOsUrl(),
            target: "_blank",
            rel: "noopener noreferrer",
            text: "↗",
            style: "flex:none;padding:4px 8px",
            title: embView === "awnix" ? "Open awnix Linux 7 in full tab" : "Open AitherOS in full tab",
          }),
        ]));
      }

      renderEmbBar();
      // Tier-gated Wave 3 Omni-Search & Stack Bar:
      // Tier 1 HomeOS (Hearth + a30.sh/AitherSearch, zero Dev/Work/HPC clutter)
      // Tier 2 AitherOS (+ OpenCopilot IDE + AW Stack, zero Hydra/HPC clutter)
      // Tier 3 UprizeOS (+ Hydra Business Suite A2A + 5-Specialist Workforce, zero Fairies HPC clutter)
      // Tier 4 Fairies (Everything unlocked: Cluster, Beadspace, NeuralNet Universe L0-L12, HPC)
      var TIER_RANK = { homeos: 1, aitheros: 2, uprizeos: 3, fairies: 4 };
      var omniWrap = el("div", {
        id: "oawOsOmniWrap",
        style: "display:flex;flex-direction:column;gap:6px;padding:6px 10px;border-bottom:1px solid var(--line);background:var(--sheet);flex:none",
      });
      var omniForm = el("form", {
        id: "oawOsOmniForm",
        autocomplete: "off",
        style: "display:flex;align-items:center;gap:6px;min-width:0",
      });
      var omniIn = el("input", {
        id: "oawOsOmniIn",
        type: "search",
        "aria-label": "Search local OS system or live web via a30.sh",
        placeholder: "Search HomeOS, Hearth, mesh devices, or the web via a30.sh…",
        style: "flex:1;min-width:0;height:30px;padding:4px 9px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);font-size:12px",
      });
      var omniBtn = el("button", {
        type: "submit",
        className: "oaw-btn oaw-btn-sm",
        text: "a30.sh",
        title: "Search local OS system + live cited a30.sh web answers",
        style: "flex:none;height:30px;padding:0 10px;font-weight:700",
      });
      omniForm.appendChild(omniIn);
      omniForm.appendChild(omniBtn);
      var omniChips = el("div", {
        id: "oawOsOmniChips",
        style: "display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:11px",
      });
      function syncOmniForTier() {
        var curT = normalizeUprizeTier(state.osTier, state.mode);
        var rank = TIER_RANK[curT] || 1;
        omniIn.placeholder = curT === "homeos"
          ? "Search HomeOS, Hearth, mesh devices, or the web via a30.sh…"
          : curT === "aitheros"
            ? "Search AitherOS, OpenCopilot, AW stack, or live web via a30.sh…"
            : curT === "uprizeos"
              ? "Search UprizeOS, Hydra A2A suite, OpenCopilot, or a30.sh Workforce…"
              : "Search Fairies Cluster, Beadspace, Hydra, OpenCopilot, or a30.sh…";
        omniChips.innerHTML = "";
        var hearthTarget = "https://app.aitherium.com/hearth?home=" + encodeURIComponent(state.activeSlug || "home") +
          (state.projectName ? ("&home_name=" + encodeURIComponent(state.projectName)) : "");
        var hearthHref = state.signedIn
          ? ("/auth/aitherium/sso?next=" + encodeURIComponent(hearthTarget))
          : hearthTarget;
        var links = [
          { min: 1, text: "a30.sh Search", href: "https://a30.sh/", ext: true },
          { min: 1, text: "HomeOS Hub", href: "https://home.aitherium.com/", ext: true },
          { min: 1, text: "Hearth", href: hearthHref, ext: true },
          { min: 1, text: "Headscale Mesh", href: "/mesh?home=" + encodeURIComponent(state.activeSlug || ""), ext: false },
          { min: 1, text: "Android v1.9.50", href: "https://github.com/Aitherium/awdk/releases/tag/aither-android-v1.9.50", ext: true },
          { min: 2, text: "AitherOS Hub", href: "https://aither.aitherium.com/", ext: true },
          { min: 2, text: "OpenCopilot IDE", href: "https://copilot.aitherium.com/", ext: true },
          { min: 2, text: "AW Stack", href: "/developers", ext: false },
          { min: 3, text: "UprizeOS · Hydra A2A", href: "https://uprize.aitherium.com/", ext: true },
          { min: 4, text: "Fairies Cluster", href: "https://fairies.space/", ext: true },
        ];
        links.forEach(function (lk) {
          if (rank < lk.min) return;
          var props = { className: "oaw-btn oaw-btn-sm", href: lk.href, text: lk.text, style: "padding:2px 7px;font-size:10.5px" };
          if (lk.ext) { props.target = "_blank"; props.rel = "noopener noreferrer"; }
          omniChips.appendChild(el("a", props));
        });
      }
      var _origRenderEmbBar = renderEmbBar;
      renderEmbBar = function () {
        _origRenderEmbBar();
        syncOmniForTier();
      };
      syncOmniForTier();
      var omniOut = el("div", {
        id: "oawOsOmniOut",
        hidden: true,
        style: "max-height:220px;overflow:auto;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--paper);font-size:12px;line-height:1.45;color:var(--ink)",
      });
      omniForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var q = String(omniIn.value || "").trim();
        if (!q) { omniOut.hidden = true; return; }
        var curT = normalizeUprizeTier(state.osTier, state.mode);
        var rank = TIER_RANK[curT] || 1;
        var qLow = q.toLowerCase();
        var sysCatalog = [
          { min: 1, tier: "homeos", title: "HomeOS · Hearth Personal & Family Hub", desc: "Local-first memory, calendar, todos, Family Shield · home.aitherium.com · adk home", href: "https://home.aitherium.com/" },
          { min: 1, tier: "homeos", title: "Aither Android v1.9.50 + Hearth & a30.sh Plugins", desc: "Pair over Headscale (hs.aitherium.com) + Tailscale secure mesh", href: "https://github.com/Aitherium/awdk/releases/tag/aither-android-v1.9.50" },
          { min: 1, tier: "homeos", title: "Secure Mesh (Headscale hs.aitherium.com + Tailscale)", desc: "Enroll PC, DGX Spark & Android devices via /mesh", href: "/mesh" },
          { min: 2, tier: "aitheros", title: "AitherOS · OpenCopilot Web & Local IDE", desc: "aither.aitherium.com + copilot.aitherium.com · Fusion/BYOK coding & PR verification + a30.sh search", href: "https://copilot.aitherium.com/" },
          { min: 2, tier: "aitheros", title: "AW Stack CLI (awdk · awsh · awnode · awtunnel)", desc: "Run: pip install awdk && adk login && adk connect --stack", href: "/developers" },
          { min: 3, tier: "uprizeos", title: "UprizeOS · A2A 10-Headed Hydra Business Suite", desc: "uprize.aitherium.com · SalesCompel, Servidora, Sophidora, Gidora, SignXLine, SereneHR, WhisperWell, GreetWell, DataWell, ZeroAuthy", href: "https://uprize.aitherium.com/" },
          { min: 4, tier: "fairies", title: "Fairies · Cluster, Beadspace & NeuralNet Universe L0-L12", desc: "fairies.space · fairies.aitherium.com · sovereign HPC cluster, 1M-particle WebGL2 & distributed awzeal-core", href: "https://fairies.space/" },
        ];
        var sysHits = sysCatalog.filter(function (it) {
          return rank >= it.min && (it.title + " " + it.desc + " " + it.tier).toLowerCase().indexOf(qLow) !== -1;
        });
        omniOut.hidden = false;
        omniOut.innerHTML = "";
        omniOut.appendChild(el("div", { style: "display:flex;justify-content:space-between;align-items:center;margin-bottom:6px" }, [
          el("strong", { text: "Searching " + labelForUprizeTier(curT) + " system + a30.sh specialists…" }),
          el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "✕", onClick: function () { omniOut.hidden = true; } }),
        ]));
        fetch("/api/search", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "x-openaw-csrf": "1" },
          body: JSON.stringify({ query: q, mode: curT === "uprizeos" ? "deep" : "quick", synthesize: true, max_results: 6 }),
        })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            omniOut.innerHTML = "";
            var specs = (d && Array.isArray(d.specialists_dispatched) && d.specialists_dispatched.length)
              ? (" · " + d.specialists_dispatched.slice(0, 4).join(", "))
              : "";
            omniOut.appendChild(el("div", { style: "display:flex;justify-content:space-between;align-items:center;margin-bottom:6px" }, [
              el("strong", { text: ((d && d.provider) || "a30.sh") + specs }),
              el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "✕", onClick: function () { omniOut.hidden = true; } }),
            ]));
            if (sysHits.length) {
              var sBox = el("div", { style: "margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--line)" });
              sysHits.slice(0, 3).forEach(function (h) {
                sBox.appendChild(el("div", { style: "margin-bottom:4px" }, [
                  el("a", { href: h.href, target: h.href.startsWith("http") ? "_blank" : "_self", rel: "noopener noreferrer", text: "◈ " + h.title, style: "font-weight:700;color:var(--accent)" }),
                  el("div", { text: h.desc, style: "font-size:11px;color:var(--muted)" }),
                ]));
              });
              omniOut.appendChild(sBox);
            }
            if (d && d.answer) {
              omniOut.appendChild(el("div", { text: String(d.answer).slice(0, 520), style: "margin-bottom:6px;white-space:pre-wrap" }));
            }
            var resList = (d && Array.isArray(d.results)) ? d.results : [];
            resList.slice(0, 4).forEach(function (r, idx) {
              if (!r || !r.url) return;
              omniOut.appendChild(el("div", { style: "margin-top:3px;font-size:11px" }, [
                el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer", text: "[" + (idx + 1) + "] " + (r.title || r.url), style: "color:var(--accent)" }),
              ]));
            });
          })
          .catch(function () {
            omniOut.textContent = "Search unavailable right now — local system matches above still work.";
          });
      });
      omniWrap.appendChild(omniForm);
      omniWrap.appendChild(omniChips);
      omniWrap.appendChild(omniOut);
      if (embBar.parentNode) embBar.parentNode.insertBefore(omniWrap, embBar.nextSibling);
      ensureEmbFrames();
      return {
        openWindow: function (kind) {
          embView = (kind === "awnix" || kind === "awnix_linux") ? "awnix" : "aitheros";
          if (kind && kind !== "aitheros" && kind !== "awnix" && kind !== "awnix_linux") {
            state.launchOsApp = kind;
          }
          renderEmbBar();
          ensureEmbFrames();
        },
        openApp: function (appId) {
          embView = (appId === "awnix" || appId === "awnix_linux") ? "awnix" : "aitheros";
          renderEmbBar();
          ensureEmbFrames();
        },
        setMode: function (m) {
          if (m !== "personal" && m !== "company") return;
          state.mode = m;
          state.osTier = m === "personal" ? "homeos" : (state.osTier === "homeos" ? "aitheros" : state.osTier);
          renderEmbBar();
          ensureEmbFrames();
        },
        destroy: function () {
          if (typeof window !== "undefined") window.removeEventListener("openaw:uprize-tier-changed", onTierChangedEv);
          try { if (embOsFrame) embOsFrame.src = "about:blank"; } catch (_) {}
          try { if (embLinuxFrame) embLinuxFrame.src = "about:blank"; } catch (_) {}
        },
      };
    }

    var root = el("div", { className: "oaw-os" + (o.embedded ? " is-embedded" : "") + (state.narrow ? " is-narrow" : "") });
    var topbar = el("div", { className: "oaw-os-topbar" });
    var body = el("div", { className: "oaw-os-body" });
    var railScrim = el("div", {
      className: "oaw-os-rail-scrim",
      hidden: true,
      onClick: function () { state.railCollapsed = true; renderTopbar(); renderRail(); },
    });
    var rail = el("aside", { className: "oaw-os-rail", "aria-label": "Apps in AitherOS Online" });
    var stage = el("div", { className: "oaw-os-stage" });
    body.appendChild(railScrim);
    body.appendChild(rail);
    body.appendChild(stage);
    root.appendChild(topbar);
    root.appendChild(body);
    container.innerHTML = "";
    container.appendChild(root);

    if (!o.embedded && typeof document !== "undefined" && document.body) {
      document.body.classList.add("oaw-os-active");
      if (typeof MutationObserver !== "undefined") {
        var focusMo = new MutationObserver(function () {
          if (!root.isConnected) {
            if (!document.querySelector(".oaw-os:not(.is-embedded)")) {
              document.body.classList.remove("oaw-os-active");
            }
            focusMo.disconnect();
          }
        });
        focusMo.observe(document.body, { childList: true, subtree: true });
      }
    }

    if (typeof ResizeObserver !== "undefined") {
      try {
        var ro = new ResizeObserver(function (entries) {
          var w = entries && entries[0] && entries[0].contentRect ? entries[0].contentRect.width : root.clientWidth;
          if (!w) return;
          var nextNarrow = w < 860;
          if (nextNarrow !== state.narrow) {
            state.narrow = nextNarrow;
            root.classList.toggle("is-narrow", nextNarrow);
            if (!state.userToggledRail) state.railCollapsed = true;
            if (wsHandle && typeof wsHandle.setLayout === "function") {
              var nextLay = (o.embedded || nextNarrow) ? "1up" : "split";
              state.wsLayout = nextLay;
              wsHandle.setLayout(nextLay);
            }
            renderTopbar();
            renderRail();
          }
        });
        ro.observe(root);
      } catch (_) {}
    }

    function openApp(appId, customApp) {
      if (appId === "desktop" || appId === "aitheros") {
        openWorkstationWindow("aitheros");
        return;
      }
      if (appId === "awnix_linux" || appId === "awnix") {
        openWorkstationWindow("awnix");
        return;
      }
      if (WS_WINDOW_DEFS[appId] && !customApp) {
        openWorkstationWindow(appId);
        return;
      }
      state.activeApp = appId;
      state.customApp = customApp || null;
      if (appId !== "desktop") state.launchOsApp = "";
      state.railCollapsed = true;
      renderTopbar();
      renderRail();
      mountActiveApp();
    }

    function renderInstallGate(g) {
      var primarySlug = g.storeSlugs[0];
      var busy = state.installingSlug === primarySlug;
      var card = el("div", { style: "max-width:640px;margin:32px auto;padding:22px 24px;border-radius:14px;background:var(--sheet,var(--surface));border:1px solid var(--line);display:grid;gap:12px" }, [
        el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap" }, [
          el("div", { style: "display:flex;align-items:center;gap:10px" }, [
            el("span", { className: "oaw-os-appic", style: "width:34px;height:34px;font-size:15px", text: g.icon }),
            el("div", null, [
              el("h3", { style: "margin:0;font-size:17px;color:var(--ink)", text: g.label + " · s/" + state.activeSlug }),
              el("span", { style: "font-family:var(--mono,monospace);font-size:11px;color:var(--muted)", text: g.priceLabel + " · App-Gated inside AitherOS Online" }),
            ]),
          ]),
        ]),
        el("p", { style: "margin:0;font-size:13px;line-height:1.5;color:var(--muted)", text: g.summary }),
        el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:4px" }, [
          g.free ? el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri",
            disabled: busy,
            text: busy ? ("Installing " + g.label + "…") : ("Install " + g.label + " in s/" + state.activeSlug + " (Free)"),
            onClick: async function () {
              state.installingSlug = primarySlug;
              mountActiveApp();
              try {
                await apiJson("/api/store/install", {
                  method: "POST",
                  body: JSON.stringify({ app_slug: primarySlug, workspace_id: state.activeSlug }),
                });
                state.installedSlugs[primarySlug] = true;
                if (o.onToast) o.onToast("Installed " + g.label + " in s/" + state.activeSlug);
                await loadWorkspaceData();
              } catch (err) {
                if (o.onToast) o.onToast(err.message || "Install failed");
              } finally {
                state.installingSlug = "";
                mountActiveApp();
              }
            },
          }) : el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri",
            text: "Get " + g.label + " in Apps & Store (" + g.priceLabel + ") →",
            onClick: function () { openApp("store"); },
          }),
          el("button", {
            type: "button",
            className: "oaw-btn",
            text: "Browse Free Workspace Apps",
            onClick: function () { openApp("store"); },
          }),
        ]),
      ]);
      stage.appendChild(card);
    }

    function mountActiveApp() {
      destroyOsRemoteHandle();
      stage.innerHTML = "";
      var sSlug = state.activeSlug;
      var app = state.activeApp || "workstation";
      if (state.mode === "personal" && COMPANY_ONLY_APPS[app]) {
        stage.appendChild(el("div", { className: "oaw-os-extras", style: "padding-top:28px" }, [
          el("section", { className: "oaw-os-exsec", style: "max-width:620px;margin:0 auto;width:100%" }, [
            el("div", { className: "oaw-os-exhead" }, [el("h3", { text: "Hidden in Personal Workstation" }), el("span", { className: "oaw-pill oaw-pill-ok", text: "Private" })]),
            el("p", { className: "oaw-os-excard-desc", style: "margin:0 0 12px", text: "Company Space apps stay out of your private workstation. Switch to Company Space · s/" + sSlug + " to open this app." }),
            el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
              el("button", { type: "button", className: "oaw-btn oaw-btn-pri", text: "Switch to Company Space", onClick: function () { setMode("company"); } }),
              el("button", { type: "button", className: "oaw-btn", text: "Back to Workstation", onClick: function () { openApp("workstation"); } }),
            ]),
          ]),
        ]));
        return;
      }
      if (app === "workstation") {
        var wsHost = el("div", { style: "flex:1;height:100%;min-height:0;display:flex;flex-direction:column" });
        stage.appendChild(wsHost);
        wsHandle = mountWorkstation(wsHost, {
          mode: state.mode,
          slug: sSlug,
          projectName: state.projectName,
          embedded: Boolean(o.embedded),
          defaultLayout: (o.embedded || state.narrow) ? "1up" : "split",
          signedIn: Boolean(o.signedIn),
          isLead: Boolean(o.isLead),
          canWrite: Boolean(o.canWrite || o.isLead),
          onToast: o.onToast,
          onSignIn: o.onSignIn,
          mountStrataApp: o.mountStrataApp,
          mountAppsStore: o.mountAppsStore,
          mountStudioBuilder: o.mountStudioBuilder,
          onStartBuild: o.onStartBuild,
          onLaunchBuiltApp: o.onLaunchBuiltApp,
          onDeleteBuiltApp: o.onDeleteBuiltApp,
          getBuiltApps: o.getBuiltApps,
          getEcosystemApps: o.getEcosystemApps,
          onOpenEcosystemApp: o.onOpenEcosystemApp,
          onOpenTokens: o.onOpenTokens,
          onLayoutChange: function (l) {
            if (state.wsLayout !== l) { state.wsLayout = l; renderTopbar(); }
          },
          onOpenSpaceTab: function (ch) {
            if (ch === "__mesh__") { openWorkstationWindow("vault"); return; }
            if (o.onBackToCollab) o.onBackToCollab(ch);
          },
        });
        if (state.narrow && wsHandle.getLayout() !== "1up") {
          wsHandle.setLayout("1up");
        }
        state.wsLayout = wsHandle.getLayout();
        if (state.pendingWindow) {
          var pw = state.pendingWindow;
          state.pendingWindow = null;
          wsHandle.openWindow(pw.kind, pw.extra);
        }
        renderTopbar();
        return;
      }
      var gatedDef = GATED_APPS.find(function (g) { return g.id === app; });
      var personalDeviceApp = state.mode === "personal" && (app === "mesh" || app === "terminals");
      if (gatedDef && !state.loadingApps && !personalDeviceApp && !isGatedInstalled(gatedDef)) {
        renderInstallGate(gatedDef);
        return;
      }
      if (app === "remote_beam" && state.activeRemoteDevice) {
        var rHost = el("div", { style: "padding:14px;height:100%;min-height:560px" });
        stage.appendChild(rHost);
        if (state.activeRemoteKind === "pty") {
          osRemoteHandle = mountLiveTerminal(rHost, state.activeRemoteDevice, {
            onClose: function () { openApp("desktop"); },
            onOpenDesktop: function () { state.activeRemoteKind = "desktop"; mountActiveApp(); },
          });
        } else {
          osRemoteHandle = mountDesktopViewer(rHost, state.activeRemoteDevice, {
            onClose: function () { openApp("desktop"); },
            onOpenShell: function () { state.activeRemoteKind = "pty"; mountActiveApp(); },
          });
        }
        return;
      }
      if (app === "awnix_linux") {
        var linuxSrc = "/linux?workspace=" + encodeURIComponent(state.activeSlug || "openaw") + "&embed=desktop";
        var linuxWrap = el("div", { style: "display:flex;flex-direction:column;height:100%;min-height:580px" }, [
          el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:7px 14px;background:var(--surface-2,var(--sheet));border-bottom:1px solid var(--line);font-size:12px;color:var(--muted)" }, [
            el("span", { text: "Real Linux 7.3.4+ aarch64 kernel (awnix Browser Edition kwroot EROFS + awzeal WebGPU/WASM) running locally in this browser tab." }),
            el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" }, [
              el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "AitherOS Web Desktop", onClick: function () { openApp("desktop"); } }),
              el("a", { className: "oaw-btn oaw-btn-pri oaw-btn-sm", href: linuxSrc, target: "_blank", rel: "noopener noreferrer", text: "Open Fullscreen ↗" }),
            ]),
          ]),
          el("iframe", {
            className: "oaw-os-frame",
            style: "flex:1;min-height:0;background:var(--paper,var(--bg))",
            title: "awnix Linux 7 + awzeal",
            src: linuxSrc,
            allow: "cross-origin-isolated; clipboard-read; clipboard-write; fullscreen",
            referrerpolicy: "strict-origin-when-cross-origin",
          }),
        ]);
        stage.appendChild(linuxWrap);
        renderTopbar();
        return;
      }
      if (app === "desktop") {
        // Scope default Live Desktop strictly to devices belonging to this workspace/tenant —
        // never surface a customer node (e.g. garg-desktop) inside w/aitherium!
        var activeSlugLow = String(state.activeSlug || "").toLowerCase();
        var isGargSpace = activeSlugLow.indexOf("garg") === 0;
        var scopedRemotes = (state.remoteDevices || []).filter(function (rd) {
          var h = String((rd && (rd.hostname || rd.display_name)) || "").toLowerCase();
          var isGargBox = h.indexOf("garg") === 0 || h.indexOf("-garg") >= 0;
          if (isGargSpace) return isGargBox;
          return !isGargBox;
        });
        var firstRemote = scopedRemotes[0] || null;
        var nodePicker = scopedRemotes.length > 1 ? el("select", {
          className: "oaw-btn oaw-btn-sm",
          "aria-label": "Select live desktop node",
          onChange: function (ev) {
            var chosen = scopedRemotes.find(function (rd) { return rd.id === ev.target.value; });
            if (chosen) {
              state.activeRemoteDevice = chosen;
              firstRemote = chosen;
            }
          },
        }, scopedRemotes.map(function (rd) {
          return el("option", { value: rd.id, text: rd.display_name || rd.hostname });
        })) : null;
        var osWrap = el("div", { style: "display:flex;flex-direction:column;height:100%;min-height:580px" }, [
          el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:7px 14px;background:var(--surface-2,var(--sheet));border-bottom:1px solid var(--line);font-size:12px;color:var(--muted)" }, [
            el("span", { text: "Hosted web preview (uprize.aitherium.com) — or boot real Linux 7 (awnix + awzeal) in-browser or launch awbeam remote desktop." }),
            el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" }, [
              el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-pri oaw-btn-sm",
                text: "▶ Boot Real Linux 7 (awnix)",
                onClick: function () { openApp("awnix_linux"); },
              }),
              nodePicker,
              firstRemote ? el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-pri oaw-btn-sm",
                text: "▶ Launch Live awnix Desktop: " + (firstRemote.display_name || firstRemote.hostname),
                onClick: function () {
                  state.activeRemoteDevice = state.activeRemoteDevice && scopedRemotes.indexOf(state.activeRemoteDevice) >= 0 ? state.activeRemoteDevice : firstRemote;
                  state.activeRemoteKind = "desktop";
                  openApp("remote_beam");
                },
              }) : null,
              firstRemote ? el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-sm",
                text: "$_ Live Shell",
                onClick: function () {
                  state.activeRemoteDevice = state.activeRemoteDevice && scopedRemotes.indexOf(state.activeRemoteDevice) >= 0 ? state.activeRemoteDevice : firstRemote;
                  state.activeRemoteKind = "pty";
                  openApp("remote_beam");
                },
              }) : null,
              el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Pair your PC", onClick: function () { openApp("terminals"); } }),
            ]),
          ]),
          el("iframe", {
            className: "oaw-os-frame",
            style: "flex:1;min-height:540px",
            title: "AitherOS Online Living Desktop",
            src: buildOsUrl(),
            credentialless: "",
            allow: (window.OpenAWSharedEngine && typeof window.OpenAWSharedEngine.buildOsIframeAllow === "function")
              ? window.OpenAWSharedEngine.buildOsIframeAllow()
              : "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen; cross-origin-isolated",
            referrerpolicy: "strict-origin-when-cross-origin",
          }),
        ]);
        stage.appendChild(osWrap);
        return;
      }
      if (app === "custom" && state.customApp) {
        var ca = state.customApp;
        var caSlug = String(ca.slug || "").toLowerCase();
        var caName = String(ca.name || ca.slug || "").toLowerCase();
        if (caSlug.indexOf("living-desktop") >= 0 || caSlug.indexOf("aitheros-desktop") >= 0 || caName.indexOf("living desktop") >= 0) {
          state.activeApp = "desktop";
          state.customApp = null;
          renderTopbar();
          renderRail();
          mountActiveApp();
          return;
        }
        if (caSlug.indexOf("salescompel") >= 0 || caName.indexOf("salescompel") >= 0) {
          state.installedSlugs["salescompel"] = true;
          state.activeApp = "gtm";
          state.customApp = null;
          renderTopbar();
          renderRail();
          mountActiveApp();
          return;
        }
        var targetUrl = ca.url || ca.launch_url || "";
        // Route native openAW / OccupySaaS apps & /#c=__...__ hash routes directly to native windows
        // instead of framing self (which hits X-Frame-Options: DENY -> red broken iframe icon).
        var nativeWinMap = {
          gidora: "tasks",
          signxline: "docs",
          lyrawiki: "docs",
          aitherbrowser: "browser",
          aithernexus: "nexus",
          aithersense: "sense",
          aitherchat: "ai",
          aitheraeon: "aeon",
          awsh: "term",
          "mesh-beam": "beam",
          "company-rooms": "room",
          "xr-whiteboard": "room",
          "virtual-stage": "room",
          "auto-ontology": "swarms",
          aitherone: "one",
          "aither-mail": "mail",
          "aither-studio": "studio",
          "aither-strata": "strata",
          awnix: "awnix",
        };
        var hashChMatch = /^\/?#c=(__[a-z0-9_]+__)/i.exec(targetUrl);
        var hashCh = hashChMatch ? hashChMatch[1].toLowerCase() : "";
        var hashWinMap = {
          __tasks__: "tasks",
          __docs__: "docs",
          __wiki__: "docs",
          __browser__: "browser",
          __nexus__: "nexus",
          __sense__: "sense",
          __chat__: "ai",
          __aeon__: "aeon",
          __terminals__: "term",
          __mesh__: "beam",
          __room__: "room",
          __swarms__: "swarms",
          __agents__: "agents",
          __dev__: "repos",
        };
        var mappedWin = nativeWinMap[caSlug] || (hashCh && hashWinMap[hashCh]) || "";
        if (mappedWin) {
          state.customApp = null;
          openWorkstationWindow(mappedWin);
          return;
        }
        if (hashCh && typeof o.onBackToCollab === "function") {
          state.customApp = null;
          o.onBackToCollab(hashCh);
          return;
        }
        if (
          caSlug.indexOf("relay") >= 0 ||
          caName.indexOf("aitherrelay") >= 0 ||
          /relay\.aitherium\.com|aitherium\.com\/relay/i.test(targetUrl)
        ) {
          var msgUrl = "/messages?embed=1&space=" + encodeURIComponent(sSlug);
          var relayWrap = el("div", { style: "display:flex;flex-direction:column;height:100%;min-height:580px" }, [
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 14px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)" }, [
              el("div", { style: "display:flex;align-items:center;gap:10px;min-width:0" }, [
                el("b", { style: "font-size:13.5px;color:var(--ink);white-space:nowrap", text: ca.name || "AitherRelay Comms" }),
                el("span", { style: "font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: "Live sovereign chat, Company Rooms & Relay channels for " + curEntityTag() }),
              ]),
              el("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, [
                el("a", { className: "oaw-btn oaw-btn-sm", href: "/messages?space=" + encodeURIComponent(sSlug), target: "_blank", rel: "noopener noreferrer", text: "Full Messenger ↗" }),
                targetUrl ? el("a", { className: "oaw-btn oaw-btn-sm", href: targetUrl, target: "_blank", rel: "noopener noreferrer", text: "Relay Web ↗" }) : null,
              ]),
            ]),
            el("iframe", {
              className: "oaw-os-frame",
              style: "flex:1;min-height:540px",
              title: (ca.name || "AitherRelay Comms") + " — " + curEntityTag(),
              src: msgUrl,
              allow: "clipboard-read; clipboard-write; microphone; camera; fullscreen",
            }),
          ]);
          stage.appendChild(relayWrap);
          return;
        }
        // Only frame origins permitted by CSP frame-src + cooperative framing headers;
        // auto-append embed=1 for same-origin openAW pages so worker strips X-Frame-Options.
        var resolvedEmbedUrl = "";
        var canSafelyFrame = false;
        if (targetUrl && !/\.apk(\?|$)|\/android(\?|$)|github\.com\/.*\/releases/i.test(targetUrl)) {
          try {
            var parsedU = new URL(targetUrl, window.location.origin);
            var isSameOrig = parsedU.origin === window.location.origin;
            var isAllowedExt = /^https:\/\/(aitherium\.com|studio\.aitherium\.com|arc\.aitherium\.com|index\.aitherium\.com)$/i.test(parsedU.origin);
            if (isSameOrig && parsedU.pathname !== "/" && !parsedU.hash.startsWith("#c=")) {
              if (!parsedU.searchParams.has("embed")) parsedU.searchParams.set("embed", "1");
              resolvedEmbedUrl = parsedU.pathname + parsedU.search + parsedU.hash;
              canSafelyFrame = true;
            } else if (isAllowedExt) {
              resolvedEmbedUrl = parsedU.href;
              canSafelyFrame = true;
            }
          } catch (_) {}
        }
        if (!canSafelyFrame) {
          stage.appendChild(el("div", { className: "oaw-os-extras", style: "padding-top:24px" }, [
            el("section", { className: "oaw-os-exsec", style: "max-width:680px;margin:0 auto;width:100%" }, [
              el("div", { className: "oaw-os-exhead" }, [
                el("h3", { text: ca.name || ca.slug }),
                el("span", { className: "oaw-os-appbadge", text: targetUrl ? "External / Protected Origin" : "Installed App" }),
              ]),
              el("p", { className: "oaw-os-excard-desc", style: "margin:0 0 10px", text: ca.description || ("Installed in " + curEntityTag() + ". Open directly in AitherBrowser (no iframe limits) or launch in a dedicated tab.") }),
              targetUrl ? el("div", { style: "font-family:var(--mono,monospace);font-size:11.5px;color:var(--muted);padding:7px 10px;border-radius:8px;border:1px solid var(--line);background:var(--paper,var(--bg));margin-bottom:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: targetUrl }) : null,
              el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
                targetUrl ? el("button", {
                  type: "button",
                  className: "oaw-btn oaw-btn-pri",
                  text: "◎ Open in AitherBrowser",
                  onClick: function () { openWorkstationWindow("browser", { url: targetUrl }); },
                }) : null,
                targetUrl ? el("a", { className: "oaw-btn", href: targetUrl, target: "_blank", rel: "noopener noreferrer", text: "Open in New Tab ↗" }) : null,
                el("button", { type: "button", className: "oaw-btn", text: "Apps & Store", onClick: function () { openApp("store"); } }),
              ]),
            ]),
          ]));
          return;
        }
        var wrap = el("div", { style: "display:flex;flex-direction:column;height:100%;min-height:580px" }, [
          el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 14px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)" }, [
            el("div", { style: "display:flex;align-items:center;gap:10px;min-width:0" }, [
              el("b", { style: "font-size:13.5px;color:var(--ink);white-space:nowrap", text: ca.name || ca.slug }),
              ca.description ? el("span", { style: "font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: ca.description }) : null,
            ]),
            targetUrl ? el("a", { className: "oaw-btn oaw-btn-sm", href: targetUrl, target: "_blank", rel: "noopener noreferrer", text: "Pop out ↗" }) : null,
          ]),
          el("iframe", {
            className: "oaw-os-frame",
            style: "flex:1;min-height:540px",
            title: ca.name || ca.slug || "Workspace App",
            src: resolvedEmbedUrl,
            allow: "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen",
            referrerpolicy: "strict-origin-when-cross-origin",
          }),
        ]);
        stage.appendChild(wrap);
        return;
      }
      if (app === "store") {
        var storeHost = el("div", null);
        stage.appendChild(storeHost);
        if (window.OpenAWWorkspaceHub && typeof window.OpenAWWorkspaceHub.mountAppsStore === "function") {
          window.OpenAWWorkspaceHub.mountAppsStore(storeHost, {
            slug: sSlug,
            projectName: state.projectName,
            signedIn: Boolean(o.signedIn),
            isLead: Boolean(o.isLead),
            legacyHtml: o.legacyAppsHtml || "",
            onSignIn: o.onSignIn,
            onAppsChanged: function () { loadWorkspaceData(); },
            onOpenAgents: function (subtab, installId) {
              state._agentsSubtab = subtab || "agents";
              state._agentsInstallId = installId || "";
              openApp("agents");
            },
          });
        } else {
          storeHost.appendChild(el("div", { style: "padding:24px;color:var(--muted)", text: "Loading Apps & Store…" }));
        }
        // Unified App Directory: Custom Built Apps + Ecosystem Workbenches + Desktop & Android APKs
        var extras = el("div", { className: "oaw-os-extras" });
        var builtApps = typeof o.getCustomBuiltApps === "function" ? (o.getCustomBuiltApps() || []) : [];
        var builtSec = el("section", { className: "oaw-os-exsec" }, [
          el("div", { className: "oaw-os-exhead" }, [
            el("h3", { text: "My Custom Built Apps (" + builtApps.length + ")" }),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-pri oaw-btn-sm",
              text: "+ Build New App",
              onClick: function () { if (typeof o.onStartBuild === "function") o.onStartBuild(); },
            }),
          ]),
          builtApps.length
            ? el("div", { className: "oaw-os-exgrid" }, builtApps.map(function (ba) {
                return el("div", { className: "oaw-os-excard", style: "cursor:default" }, [
                  el("div", { className: "oaw-os-excard-top" }, [
                    el("span", { className: "oaw-os-appic", text: "⊞" }),
                    el("b", { text: ba.name || ba.slug }),
                  ]),
                  el("div", { className: "oaw-os-excard-desc", text: ba.summary || ba.prompt || "Custom generated standalone app." }),
                  el("div", { style: "display:flex;gap:8px;margin-top:auto;padding-top:4px" }, [
                    el("button", {
                      type: "button",
                      className: "oaw-btn oaw-btn-pri oaw-btn-sm",
                      text: "Launch",
                      onClick: function () { if (typeof o.onLaunchBuiltApp === "function") o.onLaunchBuiltApp(ba.slug); },
                    }),
                    el("button", {
                      type: "button",
                      className: "oaw-btn oaw-btn-sm",
                      text: "Remove",
                      onClick: function () {
                        if (typeof o.onDeleteBuiltApp === "function") o.onDeleteBuiltApp(ba.slug);
                        mountActiveApp();
                      },
                    }),
                  ]),
                ]);
              }))
            : el("div", { className: "oaw-os-excard-desc", text: "No custom built apps saved yet. Click + Build New App to generate a standalone app in seconds." }),
        ]);
        extras.appendChild(builtSec);

        var ecoApps = typeof o.getEcosystemApps === "function" ? (o.getEcosystemApps() || []) : [];
        if (ecoApps.length) {
          extras.appendChild(el("section", { className: "oaw-os-exsec" }, [
            el("div", { className: "oaw-os-exhead" }, [
              el("h3", { text: "Ecosystem Workbenches & Developer Tools (" + ecoApps.length + ")" }),
              el("span", { text: "AitherSearch · Deep Research · MCP Portal · Bricks · DarkMatter Worlds" }),
            ]),
            el("div", { className: "oaw-os-exgrid" }, ecoApps.map(function (item) {
              return el("button", {
                type: "button",
                className: "oaw-os-excard",
                onClick: function () { if (typeof o.onOpenEcosystemApp === "function") o.onOpenEcosystemApp(item); },
              }, [
                el("div", { className: "oaw-os-excard-top" }, [
                  el("span", { className: "oaw-os-appic", text: String(item.ab || item.name || "AW").slice(0, 2).toUpperCase() }),
                  el("b", { text: item.name }),
                  el("span", { className: "oaw-os-appbadge", text: item.badge || "Open →" }),
                ]),
                el("div", { className: "oaw-os-excard-desc", text: item.summary || item.tagline || "Ready-to-use Aitherium application." }),
              ]);
            })),
          ]));
        }

        var apks = [
          { ab: "Ai", name: "Aither Android", badge: "v1.9.50 ↗", href: "https://a30.run/android", ext: true, desc: "Native Aither companion app for Android phones & Wear OS watches with voice, local mesh, and Decision Cards." },
          { ab: "↓", name: "openAW Android (.apk)", badge: "v0.2.0 ↗", href: "https://github.com/Aitherium/awdk/releases/tag/openaw-android-v0.2.0", ext: true, desc: "Installable openAW mobile app for communities, Workspaces, search, and standalone generated apps." },
          { ab: "⊞", name: "Aionyn · Wesyn · Eusyra APKs", badge: "v0.1.0 ↗", href: "https://github.com/Aitherium/awdk/releases/tag/family-android-v0.1.0", ext: true, desc: "Signed family APKs for the Aionyn social vault, Wesyn library, and Eusyra mobile surfaces." },
          { ab: "✓", name: "SHA-256 & Release Verification", badge: "GitHub ↗", href: "https://github.com/Aitherium/awdk/releases/tag/openaw-android-v0.2.0", ext: true, desc: "Verify every APK checksum and inspect signed release manifests before installing." },
        ];
        extras.appendChild(el("section", { className: "oaw-os-exsec" }, [
          el("div", { className: "oaw-os-exhead" }, [
            el("h3", { text: "Desktop & Android Downloads (APKs)" }),
            el("span", { text: "Signed releases & native mobile apps" }),
          ]),
          el("div", { className: "oaw-os-exgrid" }, apks.map(function (dk) {
            return el("a", {
              className: "oaw-os-excard",
              href: dk.href,
              target: dk.ext ? "_blank" : undefined,
              rel: dk.ext ? "noopener noreferrer" : undefined,
            }, [
              el("div", { className: "oaw-os-excard-top" }, [
                el("span", { className: "oaw-os-appic", text: dk.ab }),
                el("b", { text: dk.name }),
                el("span", { className: "oaw-os-appbadge", text: dk.badge }),
              ]),
              el("div", { className: "oaw-os-excard-desc", text: dk.desc }),
            ]);
          })),
        ]));
        stage.appendChild(extras);
        return;
      }
      if (app === "mail") {
        if (window.OpenAWWorkspaceMail && typeof window.OpenAWWorkspaceMail.mount === "function") {
          window.OpenAWWorkspaceMail.mount(stage, {
            slug: sSlug,
            projectName: state.projectName,
            signedIn: Boolean(o.signedIn),
            isLead: Boolean(o.isLead),
            onSignIn: o.onSignIn,
            onToast: o.onToast,
          });
        } else {
          stage.appendChild(el("div", { style: "padding:24px;color:var(--muted)", text: "Loading AitherMail…" }));
        }
        return;
      }
      if (app === "studio") {
        var studioSub = state._studioSubtab || o.studioSubtab || "canvas";
        if (o.studioSubtab) o.studioSubtab = "";
        var studioWrap = el("div", { style: "display:flex;flex-direction:column;height:100%;min-height:580px" });
        var studioBar = el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 14px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)" }, [
          el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" }, [
            el("b", { style: "font-size:13.5px;margin-right:6px", text: "AitherStudio · " + curEntityTag() }),
            el("button", {
              type: "button",
              className: "oaw-os-ch" + (studioSub === "canvas" ? " is-on" : ""),
              text: "Live Studio (studio.aitherium.com)",
              onClick: function () { state._studioSubtab = "canvas"; mountActiveApp(); },
            }),
            el("button", {
              type: "button",
              className: "oaw-os-ch" + (studioSub === "builder" ? " is-on" : ""),
              text: "App & Artifact Builder",
              onClick: function () { state._studioSubtab = "builder"; mountActiveApp(); },
            }),
            el("button", {
              type: "button",
              className: "oaw-os-ch" + (studioSub === "dev" ? " is-on" : ""),
              text: "MCP, PAT Keys & Local CLI",
              onClick: function () { state._studioSubtab = "dev"; mountActiveApp(); },
            }),
          ]),
          el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" }, [
            el("a", {
              className: "oaw-btn oaw-btn-sm",
              href: "https://studio.aitherium.com/?workspace=" + encodeURIComponent(sSlug),
              target: "_blank",
              rel: "noopener noreferrer",
              text: "Open studio.aitherium.com ↗",
            }),
          ]),
        ]);
        studioWrap.appendChild(studioBar);
        if (studioSub === "canvas") {
          studioWrap.appendChild(el("iframe", {
            className: "oaw-os-frame",
            style: "flex:1;min-height:0",
            title: "AitherStudio (studio.aitherium.com)",
            src: "https://studio.aitherium.com/studio?mode=media&workspace=" + encodeURIComponent(sSlug) + "&embed=1",
            credentialless: "",
            allow: "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen",
            referrerpolicy: "strict-origin-when-cross-origin",
          }));
        } else if (studioSub === "builder") {
          var bHost = el("div", { style: "flex:1;overflow:auto" });
          studioWrap.appendChild(bHost);
          if (typeof o.mountStudioBuilder === "function") {
            o.mountStudioBuilder(bHost);
          } else {
            bHost.appendChild(el("div", { style: "padding:24px;color:var(--muted)", text: "Loading AitherStudio Builder…" }));
          }
        } else {
          var mcpUrl = "https://www.openaw.org/mcp?workspace=" + encodeURIComponent(sSlug);
          var mcpJson = JSON.stringify({ mcpServers: { openaw: { url: mcpUrl } } }, null, 2);
          var cliCmd = "npx @aitherium/awsh   # or: awnode connect " + sSlug + " --brain";
          studioWrap.appendChild(el("div", { className: "oaw-os-extras", style: "padding-top:18px" }, [
            el("section", { className: "oaw-os-exsec" }, [
              el("div", { className: "oaw-os-exhead" }, [
                el("h3", { text: "Streamable HTTP MCP · " + curEntityTag() }),
                el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "Copy MCP JSON", onClick: function () { copyText(mcpJson); if (o.onToast) o.onToast("Copied MCP JSON"); } }),
              ]),
              el("div", { className: "oaw-term-cmd", text: mcpJson }),
            ]),
            el("section", { className: "oaw-os-exsec" }, [
              el("div", { className: "oaw-os-exhead" }, [
                el("h3", { text: "Personal Access Tokens (oaw_pat_*)" }),
                el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "Manage Keys & MCP", onClick: function () { if (typeof o.onOpenTokens === "function") o.onOpenTokens(); else if (typeof o.onSignIn === "function") o.onSignIn(); } }),
              ]),
              el("div", { className: "oaw-os-excard-desc", text: "Mint scoped API keys to call openAW REST, OpenAPI 3.1, and MCP tools directly from your editor, agents, or CI." }),
            ]),
            el("section", { className: "oaw-os-exsec" }, [
              el("div", { className: "oaw-os-exhead" }, [
                el("h3", { text: "Run on Your Own PC (Sovereign Local)" }),
                el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy CLI", onClick: function () { copyText(cliCmd); if (o.onToast) o.onToast("Copied CLI command"); } }),
              ]),
              el("div", { className: "oaw-term-cmd", text: cliCmd }),
            ]),
          ]));
        }
        stage.appendChild(studioWrap);
        return;
      }
      if (app === "one") {
        var oneUrl = "/one?workspace=" + encodeURIComponent(sSlug) + "&embed=1";
        var oneWrap = el("div", { style: "display:flex;flex-direction:column;height:100%;min-height:" + (o.embedded ? "0" : "580px") }, [
          el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 12px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)" }, [
            el("div", { style: "display:flex;align-items:center;gap:8px;min-width:0" }, [
              el("b", { style: "font-size:13px;color:var(--ink)", text: "AitherOne · " + curEntityTag() }),
              el("span", { className: "oaw-os-wide-only", style: "font-size:11.5px;color:var(--muted)", text: "Docs, Sheets, Slides & Canvas" }),
            ]),
            el("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, [
              el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-sm",
                text: "⊞ Launch in AitherOS Desktop",
                onClick: function () { state.launchOsApp = "aitherone"; openApp("desktop"); },
              }),
              el("a", {
                className: "oaw-btn oaw-btn-sm",
                href: "/one?workspace=" + encodeURIComponent(sSlug),
                target: "_blank",
                rel: "noopener noreferrer",
                text: "Pop out ↗",
              }),
            ]),
          ]),
          el("iframe", {
            className: "oaw-os-frame",
            style: "flex:1;width:100%;height:100%;min-height:" + (o.embedded ? "0" : "540px") + ";border:0",
            title: "AitherOne — Docs, Sheets, Slides & Canvas",
            src: oneUrl,
            allow: "clipboard-read; clipboard-write; fullscreen",
          }),
        ]);
        stage.appendChild(oneWrap);
        return;
      }
      if (app === "strata") {
        if (typeof o.mountStrataApp === "function") {
          o.mountStrataApp(stage, state._strataSubtab || "strata");
          state._strataSubtab = "";
        } else {
          stage.appendChild(el("div", { style: "padding:24px;color:var(--muted)", text: "Loading AitherStrata (Files, Vault & Lockbox)…" }));
        }
        return;
      }
      if (app === "agents") {
        if (window.OpenAWWorkspaceHub && typeof window.OpenAWWorkspaceHub.mountAgentsMcp === "function") {
          window.OpenAWWorkspaceHub.mountAgentsMcp(stage, {
            slug: sSlug,
            projectName: state.projectName,
            signedIn: Boolean(o.signedIn),
            isLead: Boolean(o.isLead),
            initialSubtab: state._agentsSubtab || o.agentsSubtab || "agents",
            focusInstallId: state._agentsInstallId || o.agentsInstallId || "",
            onSignIn: o.onSignIn,
            onOpenApps: function () { openApp("store"); },
          });
          state._agentsSubtab = "";
          state._agentsInstallId = "";
        }
        return;
      }
      if (app === "room") {
        if (window.OpenAWWorkspaceSwarms && typeof window.OpenAWWorkspaceSwarms.mountSwarmsCompute === "function") {
          window.OpenAWWorkspaceSwarms.mountSwarmsCompute(stage, {
            slug: sSlug,
            projectName: state.projectName,
            signedIn: Boolean(o.signedIn),
            isLead: Boolean(o.isLead),
            initialSubtab: "rooms",
            focusedRoom: true,
            onOpenCompute: function () { openApp("swarms"); },
            onOpenApps: function () { openApp("store"); },
          });
        } else {
          stage.appendChild(el("div", { style: "padding:24px;color:var(--muted)", text: "Loading Company Room…" }));
        }
        return;
      }
      if (app === "swarms") {
        if (window.OpenAWWorkspaceSwarms && typeof window.OpenAWWorkspaceSwarms.mountSwarmsCompute === "function") {
          window.OpenAWWorkspaceSwarms.mountSwarmsCompute(stage, {
            slug: sSlug,
            projectName: state.projectName,
            signedIn: Boolean(o.signedIn),
            isLead: Boolean(o.isLead),
            initialSubtab: state._swarmsSubtab || o.swarmsSubtab || "swarms",
            onOpenApps: function () { openApp("store"); },
          });
          state._swarmsSubtab = "";
        }
        return;
      }
      if (app === "workloads") {
        if (window.OpenAWWorkloadsPanel && typeof window.OpenAWWorkloadsPanel.mount === "function") {
          window.OpenAWWorkloadsPanel.mount(stage, {
            signedIn: Boolean(o.signedIn),
            onSignIn: o.onSignIn,
            onToast: o.onToast,
          });
        } else {
          stage.appendChild(el("div", { style: "padding:24px;color:var(--muted)", text: "Loading Workloads & Routines…" }));
        }
        return;
      }
      if (app === "dev" || app === "mesh") {
        if (window.OpenAWDevPanel && typeof window.OpenAWDevPanel.mount === "function") {
          window.OpenAWDevPanel.mount(stage, sSlug, { initialTab: app === "mesh" ? "mesh" : "repos" });
        }
        return;
      }
      if (app === "terminals") {
        mountTerminals(stage, state.mode === "personal" ? "" : sSlug);
        return;
      }
      if (app === "gtm") {
        if (window.OpenAWGtmPanel && typeof window.OpenAWGtmPanel.mount === "function") {
          window.OpenAWGtmPanel.mount(stage, {
            slug: sSlug,
            projectName: state.projectName,
            signedIn: Boolean(o.signedIn),
            isLead: Boolean(o.isLead),
            canWrite: Boolean(o.canWrite || o.isLead),
            onSignIn: o.onSignIn,
            onToast: o.onToast,
          });
        }
        return;
      }
    }

    function renderRail() {
      rail.style.display = state.railCollapsed ? "none" : "";
      railScrim.hidden = Boolean(state.railCollapsed);
      if (state.railCollapsed) return;
      rail.innerHTML = "";
      var etag = curEntityTag();
      var isPersonal = state.mode === "personal";
      var openList = (wsHandle && typeof wsHandle.getOpen === "function") ? wsHandle.getOpen() : [];
      var railBtn = function (isOn, icon, label, badge, onClick, tone) {
        return el("button", { type: "button", className: "oaw-os-appbtn" + (isOn ? " is-on" : ""), onClick: onClick }, [
          el("span", { className: "oaw-os-appic" + (tone ? " " + tone : ""), text: icon }),
          el("span", { text: label }),
          badge ? el("span", { className: "oaw-os-appbadge", text: badge }) : null,
        ]);
      };

      rail.appendChild(el("div", { className: "oaw-os-rail-head" }, [
        el("span", { text: isPersonal ? "AitherOS Apps · Private" : "AitherOS Apps · " + etag }),
        el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm",
          text: "✕",
          "aria-label": "Close apps launcher",
          onClick: function () { state.railCollapsed = true; renderTopbar(); renderRail(); },
        }),
      ]));

      var scrollBox = el("div", { className: "oaw-os-rail-scroll" });
      scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "In-Browser OS Kernel" }));
      scrollBox.appendChild(railBtn(openList.indexOf("awnix") >= 0, ">_", "awnix Linux 7 + awzeal", "OS", function () { openWorkstationWindow("awnix"); }, "t-ok"));

      if (isPersonal) {
        scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "Core Apps" }));
        [
          ["browser", "◎", "AitherBrowser"],
          ["nexus", "◈", "AitherNexus"],
          ["ai", "✦", "AitherChat"],
          ["notes", "✎", "Private Notes"],
          ["beam", "▣", "awbeam & Mesh"],
          ["term", "$_", "awsh Terminal"],
          ["sense", "◉", "AitherSense"],
          ["aeon", "❖", "AitherAeon"],
          ["vault", "⬡", "Vault & Mesh"],
        ].forEach(function (it) {
          scrollBox.appendChild(railBtn(openList.indexOf(it[0]) >= 0, it[1], it[2], null, function () { openWorkstationWindow(it[0]); }));
        });
      } else {
        scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "Workspace Windows · " + etag }));
        [
          ["room", "▷", "Company Room"],
          ["tasks", "☑", "Tasks"],
          ["docs", "≡", "Docs & Wiki"],
          ["repos", "⌘", "Repos & PRs"],
          ["tunnels", "⇄", "Tunnels & Previews"],
          ["browser", "◎", "AitherBrowser"],
          ["nexus", "◈", "AitherNexus"],
          ["ai", "✦", "AitherChat"],
        ].forEach(function (it) {
          scrollBox.appendChild(railBtn(openList.indexOf(it[0]) >= 0, it[1], it[2], null, function () { openWorkstationWindow(it[0]); }));
        });
      }

      scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "10-Headed Hydra Business Suite" }));
      [
        ["salescompel", "💼", "SalesCompel", "CRM", "t-pri"],
        ["signxline", "✍", "SignXLine", "eSign", "t-gold"],
        ["greetwell", "💬", "Greetwell", "Support", "t-info"],
        ["gidora", "⬡", "Gidora", "Issues", "t-sec"],
        ["sophidora", "▤", "Sophidora", "Wiki", "t-sec"],
        ["servidora", "⚙", "Servidora", "ITSM", "t-ok"],
        ["datawell", "📊", "DataWell", "Telemetry", "t-gold"],
        ["serenehr", "◎", "SereneHR", "People", "t-info"],
        ["whisperwell", "◈", "Whisperwell", "Chat", "t-pri"],
        ["zeroauthy", "🛡", "ZeroAuthy", "IAM", "t-ok"],
      ].forEach(function (it) {
        scrollBox.appendChild(railBtn(openList.indexOf(it[0]) >= 0, it[1], it[2], it[3], function () { openWorkstationWindow(it[0]); }, it[4]));
      });

      scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "Suite & Infra" }));
      [
        ["one", "◧", "AitherOne", "t-pri"],
        ["mail", "✉", "AitherMail", "t-info"],
        ["studio", "✦", "AitherStudio", "t-sec"],
        ["strata", "▤", "AitherStrata", "t-gold"],
        ["agents", "◎", "Agents & MCP", "t-ok"],
        ["swarms", "⚡", "Swarms & Compute", "t-gold"],
        ["store", "⊞", "Apps & Store", "t-pri"],
      ].forEach(function (it) {
        scrollBox.appendChild(railBtn(openList.indexOf(it[0]) >= 0, it[1], it[2], null, function () { openWorkstationWindow(it[0]); }, it[3]));
      });

      if (state.remoteDevices.length) {
        scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "Live Remote PCs (" + state.remoteDevices.length + ")" }));
        state.remoteDevices.forEach(function (rd) {
          scrollBox.appendChild(railBtn(false, "▣", rd.display_name || rd.hostname, rd.access_role === "viewer" ? "View" : "Live", function () {
            openWorkstationWindow("beam", { device: rd });
          }, "t-ok"));
        });
      }

      if (!isPersonal) {
        var seenSlugs = {
          awsh: true, "aitheros-online": true, "aitheros-living-desktop": true, "aitheros-desktop": true,
          "living-desktop": true, "aither-strata": true, "aither-studio": true, "aither-mail": true,
          "aitherone": true, "mesh-beam": true, "company-rooms": true, "xr-whiteboard": true,
          "virtual-stage": true, "gtm-revops": true, salescompel: true, "salescompel-crm": true,
        };
        var extraInstalled = [];
        state.installedStoreApps.forEach(function (ins) {
          var sl = String(ins.app_slug || "").toLowerCase();
          if (!sl || seenSlugs[sl] || ins.status === "removed" || ins.status === "cancelled") return;
          seenSlugs[sl] = true;
          extraInstalled.push({ slug: sl, name: ins.app_name || sl, icon: (sl.slice(0, 2) || "AP").toUpperCase(), kind: "store", launch_url: ins.launch_url || "" });
        });
        state.workspaceApps.forEach(function (wa) {
          var sl = String(wa.slug || wa.id || "").toLowerCase();
          if (!sl || seenSlugs[sl]) return;
          seenSlugs[sl] = true;
          extraInstalled.push({ slug: sl, name: wa.name || sl, icon: (wa.icon || sl.slice(0, 2) || "AP").slice(0, 2), kind: "ws", url: wa.url || "", description: wa.description || "" });
        });
        if (extraInstalled.length) {
          scrollBox.appendChild(el("div", { className: "oaw-os-rail-sec", text: "More Installed (" + extraInstalled.length + ")" }));
          extraInstalled.forEach(function (ea) {
            scrollBox.appendChild(railBtn(state.activeApp === "custom" && state.customApp && state.customApp.slug === ea.slug, ea.icon, ea.name, null, function () { openApp("custom", ea); }));
          });
        }
      }

      var footBox = el("div", { className: "oaw-os-rail-foot" }, [
        isPersonal
          ? el("button", { type: "button", className: "oaw-btn oaw-os-rail-switch", text: "Switch to Company Space · " + etag, onClick: function () { setMode("company"); } })
          : el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-os-rail-switch", text: "+ Workspace Apps (" + state.storeCatalogCount + ")", onClick: function () { openWorkstationWindow("store"); } }),
      ]);
      rail.appendChild(scrollBox);
      rail.appendChild(footBox);
    }

    function renderTopbar() {
      root.classList.toggle("is-fs", state.fullscreen);
      topbar.innerHTML = "";
      var curSlug = state.activeSlug;
      var etag = curEntityTag();
      var wsSwitcher = null;
      if (state.projects.length) {
        var buckets = { w: [], h: [], s: [], p: [] };
        state.projects.forEach(function (proj) {
          var pfx = entityPrefixOf(proj);
          (buckets[pfx] || buckets.s).push(proj);
        });
        var groupDefs = [
          ["w", "Worlds (Orgs) · /w/"],
          ["h", "HomeOS Spaces · /h/"],
          ["s", "Spaces · /s/"],
          ["p", "Projects · /p/"],
        ];
        wsSwitcher = el("select", {
          className: "oaw-term-sel",
          style: "width:auto;max-width:230px;padding:4px 8px;font-size:11.5px",
          "aria-label": "Switch World (/w/), HomeOS (/h/), Space (/s/), or Project (/p/)",
          onChange: function () {
            state.activeSlug = wsSwitcher.value;
            var hit = state.projects.find(function (p) { return (p.slug || String(p.name || "").toLowerCase()) === state.activeSlug; });
            state.projectName = (hit && hit.name) || state.activeSlug;
            state.mode = entityPrefixOf(hit) === "h" ? "personal" : "company";
            loadWorkspaceData();
            mountActiveApp();
          },
        }, groupDefs.map(function (gd) {
          var items = buckets[gd[0]] || [];
          if (!items.length) return null;
          return el("optgroup", { label: gd[1] }, items.map(function (p) {
            var s = p.slug || String(p.name || "").toLowerCase();
            var opt = el("option", { value: s, text: gd[0] + "/" + s + " · " + (p.name || s) });
            if (s === curSlug) opt.selected = true;
            return opt;
          }));
        }));
      } else {
        wsSwitcher = el("span", { style: "font-family:var(--mono,'JetBrains Mono',monospace);font-size:11px;color:var(--muted)", text: etag });
      }

      topbar.appendChild(el("div", { className: "oaw-os-brand", style: "flex-wrap:nowrap;white-space:nowrap;flex:none" }, [
        el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm",
          text: state.railCollapsed ? "☰ Apps" : "✕ Apps",
          title: state.railCollapsed ? "Show apps sidebar" : "Hide apps sidebar",
          onClick: function () { state.userToggledRail = true; state.railCollapsed = !state.railCollapsed; renderTopbar(); renderRail(); },
        }),
        (!o.embedded && o.onBackToCollab) ? el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm oaw-os-wide-only",
          text: "← " + etag,
          onClick: function () { o.onBackToCollab("updates"); },
        }) : null,
        el("div", { className: "oaw-mb-seg", role: "tablist", "aria-label": "Workstation context" }, [
          el("button", {
            type: "button",
            role: "tab",
            "aria-selected": state.mode === "personal" ? "true" : "false",
            className: "is-private" + (state.mode === "personal" ? " is-on" : ""),
            text: "Home",
            onClick: function () { setMode("personal"); },
          }),
          el("button", {
            type: "button",
            role: "tab",
            "aria-selected": state.mode === "company" ? "true" : "false",
            className: state.mode === "company" ? "is-on" : "",
            text: etag,
            onClick: function () { setMode("company"); },
          }),
        ]),
        (state.mode === "company" && !state.narrow && !o.embedded) ? wsSwitcher : null,
      ]));

      var ms = state.meshStats;
      var statusFull = ms
        ? ("Mesh " + ms.online + "/" + ms.total + " online · " + ms.live + " live" + (ms.gpu ? " · GPU " + ms.gpu : ""))
        : "Mesh status…";
      var statusPill = el("span", { className: "oaw-mb-status", title: statusFull }, [
        el("span", { className: "oaw-mb-dot" + (ms ? (ms.live ? " is-ok" : " is-warn") : "") }),
        ms ? (ms.online + "/" + ms.total + " mesh") : "Mesh…",
      ]);
      var wsActive = state.activeApp === "workstation";
      var layoutSeg = wsActive ? el("div", { className: "oaw-mb-seg", role: "group", "aria-label": "Window layout" }, [["1up", "1-Up"], ["split", "Split"], ["grid", "Grid"]].map(function (pair) {
        return el("button", {
          type: "button",
          className: state.wsLayout === pair[0] ? "is-on" : "",
          text: pair[1],
          onClick: function () {
            state.wsLayout = pair[0];
            if (wsHandle) wsHandle.setLayout(pair[0]);
            renderTopbar();
          },
        });
      })) : null;
      var launchKinds = workstationKinds(state.mode);
      var launcher = el("select", {
        className: "oaw-term-sel",
        style: "width:auto;max-width:124px;padding:3px 7px;font-size:11.5px",
        "aria-label": "Quick app launcher",
        onChange: function () {
          var k = launcher.value;
          launcher.value = "";
          if (k) openWorkstationWindow(k);
        },
      }, [el("option", { value: "", text: "+ Window…" })].concat(launchKinds.map(function (k) {
        return el("option", { value: k, text: WS_WINDOW_DEFS[k].icon + "  " + WS_WINDOW_DEFS[k].title });
      })));

      topbar.appendChild(el("div", { style: "display:flex;gap:5px;align-items:center;flex-wrap:nowrap;flex:none" }, [
        !o.embedded ? el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm",
          title: "Focus real in-browser awnix Linux 7 + awzeal kernel",
          onClick: function () { openWorkstationWindow("awnix"); },
        }, [
          el("span", { className: "oaw-mb-dot is-ok" }),
          "awnix",
        ]) : null,
        statusPill,
        layoutSeg,
        launcher,
        !o.embedded ? el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm oaw-os-wide-only",
          text: state.fullscreen ? "Exit" : "Fullscreen",
          onClick: function () { state.fullscreen = !state.fullscreen; renderTopbar(); },
        }) : null,
        !o.embedded ? el("a", {
          className: "oaw-btn oaw-btn-sm oaw-os-wide-only",
          href: "/linux?workspace=" + encodeURIComponent(state.activeSlug || "openaw"),
          target: "_blank",
          rel: "noopener noreferrer",
          text: "↗",
          title: "Pop out awnix Linux 7 in full tab",
        }) : null,
      ]));
    }

    renderTopbar();
    renderRail();
    mountActiveApp();
    loadWorkspaceData();
    return {
      openWindow: openWorkstationWindow,
      openApp: openApp,
      setMode: setMode,
      destroy: destroyOsRemoteHandle,
    };
  }

  // ── 3. Shared helpers for Personal Workstation windows ──────────────────────
  async function apiRaw(path, opts) {
    var o = Object.assign({ credentials: "same-origin" }, opts || {});
    var method = String(o.method || "GET").toUpperCase();
    var hdrs = Object.assign({}, o.headers || {});
    if (method !== "GET" && method !== "HEAD") hdrs["X-OpenAW-CSRF"] = "1";
    if (o.body && !hdrs["content-type"]) hdrs["content-type"] = "application/json";
    o.headers = hdrs;
    try {
      var res = await fetch(path, o);
      var data = await res.json().catch(function () { return {}; });
      return { ok: res.ok, status: res.status, data: data || {} };
    } catch (err) {
      return { ok: false, status: 0, data: { error: { code: "network_error", message: (err && err.message) || "Network error" } } };
    }
  }

  function errMsg(r, fallback) {
    var e = r && r.data && r.data.error;
    return (e && (e.message || e.code)) || fallback || ("HTTP " + (r && r.status));
  }

  function errCode(r) {
    var e = r && r.data && r.data.error;
    return (e && e.code) || "";
  }

  function scopeQs(scope) {
    return "scope=" + encodeURIComponent(scope || "personal");
  }

  function scopeLabel(scope) {
    var s = String(scope || "personal");
    return s === "personal" ? "Private" : s.replace(/^space:/, "s/");
  }

  function fmtTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var now = new Date();
    return d.toDateString() === now.toDateString()
      ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  function debounce(fn, ms) {
    var t = null;
    var wrapped = function () {
      var args = arguments;
      if (t) clearTimeout(t);
      t = setTimeout(function () { t = null; fn.apply(null, args); }, ms);
    };
    wrapped.flush = function () { if (t) { clearTimeout(t); t = null; fn(); } };
    wrapped.cancel = function () { if (t) { clearTimeout(t); t = null; } };
    return wrapped;
  }

  function normalizeBrowserInput(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (s.indexOf(" ") < 0 && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(s)) return "https://" + s;
    return "https://duckduckgo.com/html/?q=" + encodeURIComponent(s);
  }

  function letterboxPoint(canvas, ev, vw, vh) {
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { nx: 0, ny: 0, x: 0, y: 0 };
    var frameAspect = (vw || 1280) / (vh || 800);
    var elemAspect = rect.width / rect.height;
    var drawW = rect.width, drawH = rect.height, offX = 0, offY = 0;
    if (elemAspect > frameAspect) { drawW = rect.height * frameAspect; offX = (rect.width - drawW) / 2; }
    else { drawH = rect.width / frameAspect; offY = (rect.height - drawH) / 2; }
    var nx = Math.max(0, Math.min(1, (ev.clientX - rect.left - offX) / (drawW || 1)));
    var ny = Math.max(0, Math.min(1, (ev.clientY - rect.top - offY) / (drawH || 1)));
    return { nx: Number(nx.toFixed(5)), ny: Number(ny.toFixed(5)), x: Math.round(nx * (vw || 1280)), y: Math.round(ny * (vh || 800)) };
  }

  // ── 4. AitherBrowser (OpenAWBrowserPanel) — real remote Chromium via signed os-edge ──
  var BROWSER_CONTROL_KEYS = {
    Enter: 1, Backspace: 1, Tab: 1, Escape: 1, Delete: 1, Home: 1, End: 1, PageUp: 1, PageDown: 1,
    ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1,
  };

  function mountBrowser(container, opts) {
    if (!container) return { destroy: function () {} };
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var state = { config: null, bookmarks: [], tabs: [], activeId: "", busy: false };
    var queue = Promise.resolve();
    var typeBuf = "";
    var typeTimer = null;
    var refreshTimer = null;

    var root = el("div", { className: "oaw-br", "data-browser-scope": scope });
    var tabsBar = el("div", { className: "oaw-br-tabs", role: "tablist", "aria-label": "AitherBrowser tabs" });
    var backBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", title: "Back", "aria-label": "Back", text: "←" });
    var fwdBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", title: "Forward", "aria-label": "Forward", text: "→" });
    var reloadBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", title: "Reload", "aria-label": "Reload", text: "↻" });
    var urlIn = el("input", { className: "oaw-in", placeholder: "Search or enter address", "aria-label": "Address bar", spellcheck: "false", autocomplete: "off" });
    var goBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "Go" });
    var starBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm oaw-br-star", title: "Bookmark this page", "aria-label": "Bookmark", text: "☆" });
    var scopePill = el("span", { className: "oaw-pill " + (scope === "personal" ? "oaw-pill-ok" : ""), text: scopeLabel(scope) });
    var nav = el("div", { className: "oaw-br-nav" }, [backBtn, fwdBtn, reloadBtn, urlIn, goBtn, starBtn, scopePill]);
    var bmStrip = el("div", { className: "oaw-br-bms", "aria-label": "Bookmarks" });
    var canvas = el("canvas", { className: "oaw-br-canvas", tabindex: "0", "aria-label": "AitherBrowser viewport" });
    var ctx2d = canvas.getContext("2d");
    var overlayMsg = el("div", { text: "Loading AitherBrowser…" });
    var overlayActions = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;justify-content:center" });
    var overlay = el("div", { className: "oaw-br-overlay" }, [overlayMsg, overlayActions]);
    var view = el("div", { className: "oaw-br-view" }, [canvas, overlay]);
    var footL = el("span", { text: "Remote Chromium via signed os-edge" });
    var footR = el("span", { text: "" });
    var foot = el("div", { className: "oaw-br-foot" }, [footL, footR]);
    root.appendChild(tabsBar);
    root.appendChild(nav);
    root.appendChild(bmStrip);
    root.appendChild(view);
    root.appendChild(foot);
    container.innerHTML = "";
    container.appendChild(root);

    function activeTab() {
      return state.tabs.find(function (t) { return t.id === state.activeId; }) || null;
    }

    function showOverlay(msg, actions) {
      overlay.hidden = false;
      overlayMsg.textContent = msg;
      overlayActions.innerHTML = "";
      (actions || []).forEach(function (a) { overlayActions.appendChild(a); });
    }

    function isBookmarked(url) {
      return state.bookmarks.find(function (b) { return b.url === url; }) || null;
    }

    function renderTabs() {
      tabsBar.innerHTML = "";
      state.tabs.forEach(function (t) {
        var btn = el("button", {
          type: "button",
          role: "tab",
          className: "oaw-br-tab" + (t.id === state.activeId ? " is-on" : ""),
          title: t.url || "",
          onClick: function () { state.activeId = t.id; renderAll(); },
        }, [
          el("span", { text: t.loading ? "Loading…" : (t.title || t.url || "New Tab") }),
          el("span", {
            className: "oaw-br-tab-x",
            text: "×",
            "aria-label": "Close tab",
            onClick: function (ev) { ev.stopPropagation(); closeTab(t); },
          }),
        ]);
        tabsBar.appendChild(btn);
      });
      tabsBar.appendChild(el("button", {
        type: "button",
        className: "oaw-br-tab",
        title: "New tab",
        "aria-label": "New tab",
        text: "+",
        onClick: function () { openTab(""); },
      }));
    }

    function renderBookmarks() {
      bmStrip.innerHTML = "";
      if (!state.bookmarks.length) {
        bmStrip.appendChild(el("span", { className: "oaw-meta", text: "No bookmarks in " + scopeLabel(scope) + " yet — click ☆ to save a page." }));
        return;
      }
      state.bookmarks.forEach(function (b) {
        bmStrip.appendChild(el("button", {
          type: "button",
          className: "oaw-br-bm",
          title: b.url,
          onClick: function () { navigate(b.url); },
        }, [el("span", { text: b.title || b.url })]));
      });
    }

    function renderNav() {
      var t = activeTab();
      if (document.activeElement !== urlIn) urlIn.value = t ? (t.url || "") : "";
      var has = Boolean(t && t.sid);
      backBtn.disabled = !has;
      fwdBtn.disabled = !has;
      reloadBtn.disabled = !has;
      starBtn.disabled = !(t && t.url);
      var bm = t && t.url ? isBookmarked(t.url) : null;
      starBtn.textContent = bm ? "★" : "☆";
      starBtn.classList.toggle("is-on", Boolean(bm));
    }

    function drawTab(t) {
      if (!t || !t.screenshot) return;
      var img = new Image();
      img.onload = function () {
        if (!alive || activeTab() !== t) return;
        if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
        }
        ctx2d.drawImage(img, 0, 0);
        overlay.hidden = true;
      };
      img.src = t.screenshot;
    }

    function renderView() {
      var t = activeTab();
      if (state.config && state.config.auth_required) {
        showOverlay("Sign in to open a sandboxed AitherBrowser session.", [
          el("button", { type: "button", className: "oaw-btn oaw-btn-pri", text: "Sign in", onClick: function () { var b = document.querySelector('[data-act="signin"]'); if (b) b.click(); else window.location.hash = "#signin"; } })
        ]);
        return;
      }
      if (state.config && !state.config.edge_configured) {
        showOverlay("AitherBrowser edge is currently reconnecting. Try again in a moment — bookmarks still work.");
        return;
      }
      if (!t) {
        showOverlay("No open tabs.", [el("button", { type: "button", className: "oaw-btn oaw-btn-pri", text: "+ New Tab", onClick: function () { openTab(""); } })]);
        return;
      }
      if (t.error) {
        showOverlay(t.error, [el("button", { type: "button", className: "oaw-btn", text: "↻ Retry", onClick: function () { if (t.sid) observe(t); else reopen(t); } })]);
        return;
      }
      if (t.loading && !t.screenshot) {
        showOverlay("Loading " + (t.url || "page") + "…");
        return;
      }
      if (!t.sid && !t.loading) {
        showOverlay("Enter an address or search above to start browsing.");
        return;
      }
      drawTab(t);
    }

    function renderAll() {
      renderTabs();
      renderNav();
      renderView();
      var t = activeTab();
      footL.textContent = t && t.url ? (t.title ? t.title + " — " : "") + t.url : "Remote Chromium via signed os-edge";
      footR.textContent = (state.busy ? "Working… · " : "") + scopeLabel(scope) + (state.config && state.config.edge_host ? " · " + state.config.edge_host : "");
    }

    function applyResult(t, data) {
      if (!data) return;
      if (data.url) t.url = data.url;
      if (data.title !== undefined) t.title = data.title || "";
      if (data.screenshot) t.screenshot = data.screenshot;
      if (data.viewport && data.viewport.width) t.viewport = data.viewport;
      t.error = "";
    }

    function enqueue(fn) {
      queue = queue.then(function () {
        if (!alive) return null;
        state.busy = true;
        renderAll();
        return fn();
      }).catch(function () {}).then(function () {
        state.busy = false;
        if (alive) renderAll();
      });
      return queue;
    }

    function edgeFailureMessage(r) {
      var code = errCode(r);
      if (code === "edge_not_configured") return "AitherBrowser edge is not configured on this deployment.";
      if (code === "edge_unavailable") return "The sovereign os-edge browser is offline right now (" + errMsg(r) + "). Nothing was faked — retry in a moment.";
      if (code === "ssrf_blocked") return "Blocked: private, local, or metadata addresses are not reachable from AitherBrowser.";
      if (code === "action_not_allowed") return "That browser action is not allowed.";
      if (code === "blocked_by_policy") return "Blocked by edge policy: " + errMsg(r);
      return errMsg(r, "AitherBrowser request failed");
    }

    function openTab(url) {
      var t = { id: "bt_" + Math.random().toString(16).slice(2, 8), sid: "", url: url || "", title: "", screenshot: "", viewport: { width: 1280, height: 800 }, loading: Boolean(url), error: "" };
      state.tabs.push(t);
      state.activeId = t.id;
      renderAll();
      if (url) reopen(t);
      else urlIn.focus();
      return t;
    }

    function reopen(t) {
      return enqueue(async function () {
        t.loading = true;
        t.error = "";
        renderAll();
        var r = await apiRaw("/api/browser/session", { method: "POST", body: JSON.stringify({ scope: scope, url: t.url || undefined }) });
        t.loading = false;
        if (!r.ok) { t.error = edgeFailureMessage(r); return; }
        t.sid = r.data.sid;
        applyResult(t, r.data);
      });
    }

    function act(t, payload) {
      if (!t || !t.sid) return Promise.resolve();
      return enqueue(async function () {
        var r = await apiRaw("/api/browser/session/" + encodeURIComponent(t.sid) + "/act", { method: "POST", body: JSON.stringify(payload) });
        if (!r.ok) {
          if (r.status === 404 || r.status === 410 || errCode(r) === "session_expired") { t.sid = ""; t.error = "This browser session expired. Retry to reopen " + (t.url || "the page") + "."; return; }
          t.error = edgeFailureMessage(r);
          return;
        }
        applyResult(t, r.data);
      });
    }

    function observe(t) {
      if (!t || !t.sid) return Promise.resolve();
      return enqueue(async function () {
        var r = await apiRaw("/api/browser/session/" + encodeURIComponent(t.sid) + "/observe", { method: "POST", body: "{}" });
        if (!r.ok) {
          if (r.status === 404 || r.status === 410 || errCode(r) === "session_expired") { t.sid = ""; t.error = "This browser session expired. Retry to reopen " + (t.url || "the page") + "."; return; }
          t.error = edgeFailureMessage(r);
          return;
        }
        applyResult(t, r.data);
      });
    }

    function closeTab(t) {
      state.tabs = state.tabs.filter(function (x) { return x.id !== t.id; });
      if (state.activeId === t.id) state.activeId = state.tabs.length ? state.tabs[state.tabs.length - 1].id : "";
      if (t.sid) apiRaw("/api/browser/session/" + encodeURIComponent(t.sid), { method: "DELETE" });
      renderAll();
    }

    function navigate(raw) {
      var url = normalizeBrowserInput(raw);
      if (!url) return;
      flushTyping();
      var t = activeTab();
      if (!t) { openTab(url); return; }
      t.url = url;
      if (!t.sid) { reopen(t); return; }
      act(t, { action: "goto", url: url });
    }

    function flushTyping() {
      if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
      if (!typeBuf) return;
      var text = typeBuf;
      typeBuf = "";
      act(activeTab(), { action: "type", text: text });
    }

    // Canvas interaction mapping (click / dblclick / wheel / keyboard with 160ms coalescing)
    var clickTimer = null;
    canvas.addEventListener("click", function (ev) {
      canvas.focus();
      var t = activeTab();
      if (!t || !t.sid) return;
      var pt = letterboxPoint(canvas, ev, (t.viewport && t.viewport.width) || canvas.width, (t.viewport && t.viewport.height) || canvas.height);
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(function () {
        clickTimer = null;
        flushTyping();
        act(t, { action: "click", button: "left", x: pt.x, y: pt.y, nx: pt.nx, ny: pt.ny });
      }, 220);
    });
    canvas.addEventListener("dblclick", function (ev) {
      ev.preventDefault();
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
      var t = activeTab();
      if (!t || !t.sid) return;
      var pt = letterboxPoint(canvas, ev, (t.viewport && t.viewport.width) || canvas.width, (t.viewport && t.viewport.height) || canvas.height);
      flushTyping();
      act(t, { action: "dblclick", button: "left", x: pt.x, y: pt.y, nx: pt.nx, ny: pt.ny });
    });
    var wheelAccum = 0;
    var wheelFlush = debounce(function () {
      var t = activeTab();
      var dy = wheelAccum;
      wheelAccum = 0;
      if (!t || !t.sid || !dy) return;
      act(t, { action: "scroll", delta_x: 0, delta_y: Math.max(-2400, Math.min(2400, Math.round(dy))) });
    }, 120);
    canvas.addEventListener("wheel", function (ev) {
      var t = activeTab();
      if (!t || !t.sid) return;
      ev.preventDefault();
      wheelAccum += ev.deltaY;
      wheelFlush();
    }, { passive: false });
    canvas.addEventListener("keydown", function (ev) {
      var t = activeTab();
      if (!t || !t.sid) return;
      if (ev.key === "Tab" && ev.shiftKey) return;
      var isCombo = ev.ctrlKey || ev.metaKey || ev.altKey;
      if (!isCombo && ev.key && ev.key.length === 1) {
        ev.preventDefault();
        typeBuf += ev.key;
        if (typeTimer) clearTimeout(typeTimer);
        typeTimer = setTimeout(flushTyping, 160);
        return;
      }
      if (BROWSER_CONTROL_KEYS[ev.key] || isCombo) {
        if (isCombo && (ev.key === "Control" || ev.key === "Meta" || ev.key === "Alt" || ev.key === "Shift")) return;
        ev.preventDefault();
        flushTyping();
        var key = ev.key;
        if (isCombo) {
          var mods = [];
          if (ev.ctrlKey) mods.push("Control");
          if (ev.metaKey) mods.push("Meta");
          if (ev.altKey) mods.push("Alt");
          if (ev.shiftKey) mods.push("Shift");
          key = mods.concat([ev.key.length === 1 ? ev.key.toLowerCase() : ev.key]).join("+");
        }
        act(t, { action: "press", key: key });
      }
    });
    canvas.addEventListener("paste", function (ev) {
      var t = activeTab();
      var txt = ev.clipboardData && ev.clipboardData.getData("text");
      if (!t || !t.sid || !txt) return;
      ev.preventDefault();
      flushTyping();
      act(t, { action: "type", text: txt.slice(0, 4000) });
    });

    urlIn.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); navigate(urlIn.value); canvas.focus(); }
    });
    goBtn.addEventListener("click", function () { navigate(urlIn.value); });
    backBtn.addEventListener("click", function () { flushTyping(); act(activeTab(), { action: "back" }); });
    fwdBtn.addEventListener("click", function () { flushTyping(); act(activeTab(), { action: "forward" }); });
    reloadBtn.addEventListener("click", function () { flushTyping(); act(activeTab(), { action: "reload" }); });
    starBtn.addEventListener("click", async function () {
      var t = activeTab();
      if (!t || !t.url) return;
      var existing = isBookmarked(t.url);
      if (existing) {
        var rd = await apiRaw("/api/browser/bookmarks/" + encodeURIComponent(existing.id), { method: "DELETE" });
        if (rd.ok) state.bookmarks = state.bookmarks.filter(function (b) { return b.id !== existing.id; });
        else if (o.onToast) o.onToast(errMsg(rd, "Could not remove bookmark"));
      } else {
        var rc = await apiRaw("/api/browser/bookmarks", { method: "POST", body: JSON.stringify({ scope: scope, url: t.url, title: t.title || t.url }) });
        if (rc.ok && rc.data.bookmark) state.bookmarks.unshift(rc.data.bookmark);
        else if (!rc.ok && o.onToast) o.onToast(errMsg(rc, "Could not save bookmark"));
        else if (rc.ok) await loadConfig();
      }
      renderAll();
    });

    async function loadConfig() {
      if (o && o.signedIn === false) {
        state.config = { auth_required: true, edge_configured: true };
        renderView();
        return;
      }
      var r = await apiRaw("/api/browser/config?" + scopeQs(scope));
      if (!alive) return;
      if (r.status === 401) {
        state.config = { auth_required: true, edge_configured: true };
        renderView();
        return;
      }
      if (!r.ok) {
        state.config = { edge_configured: true };
        showOverlay(errMsg(r, "Unable to load AitherBrowser config"));
        return;
      }
      state.config = r.data;
      state.bookmarks = Array.isArray(r.data.bookmarks) ? r.data.bookmarks : [];
      renderBookmarks();
    }

    refreshTimer = setInterval(function () {
      if (!alive) return;
      if (!root.isConnected) { destroy(); return; }
      var t = activeTab();
      if (!t || !t.sid || state.busy || typeBuf || document.hidden) return;
      if (root.offsetParent === null) return;
      observe(t);
    }, 6000);

    function destroy() {
      if (!alive) return;
      alive = false;
      if (refreshTimer) clearInterval(refreshTimer);
      if (typeTimer) clearTimeout(typeTimer);
      state.tabs.forEach(function (t) { if (t.sid) apiRaw("/api/browser/session/" + encodeURIComponent(t.sid), { method: "DELETE" }); });
    }

    loadConfig().then(function () {
      renderBookmarks();
      if (!alive) return;
      if (state.config && state.config.edge_configured && o.initialUrl) openTab(o.initialUrl);
      else renderAll();
    });
    renderAll();
    return { destroy: destroy, navigate: navigate };
  }

  // ── 5. Device picker used by awbeam + awsh windows ──────────────────────────
  async function loadRemoteDevices() {
    var r = await apiRaw("/api/mesh/devices?sync=0");
    if (!r.ok) return { error: r.status === 401 ? "Sign in to reach your Mesh devices." : errMsg(r, "Unable to load Mesh devices"), devices: [] };
    var all = [].concat(r.data.devices || [], r.data.shared_devices || []);
    var seen = {};
    return {
      devices: all.filter(function (d) {
        if (!d || !d.id || !d.remote_url || seen[d.id]) return false;
        seen[d.id] = true;
        return true;
      }),
      total: (r.data.devices || []).length,
    };
  }

  function renderDevicePicker(host, label, onPick, onOpenMesh) {
    host.innerHTML = "";
    var wrap = el("div", { style: "padding:16px;display:grid;gap:10px" }, [el("div", { className: "oaw-meta", text: "Loading authorized Mesh devices…" })]);
    host.appendChild(wrap);
    loadRemoteDevices().then(function (res) {
      wrap.innerHTML = "";
      if (res.error) { wrap.appendChild(el("div", { className: "oaw-note is-warn", text: res.error })); return; }
      if (!res.devices.length) {
        wrap.appendChild(el("div", { className: "oaw-note", text: "No devices with a verified in-browser bridge yet. Set a https://*.aitherium.com or https://*.a30.link bridge URL on a device in Mesh & Beam." }));
        if (onOpenMesh) wrap.appendChild(el("button", { type: "button", className: "oaw-btn", text: "Open Mesh & Beam", onClick: onOpenMesh }));
        return;
      }
      wrap.appendChild(el("div", { style: "font-weight:700;color:var(--ink);font-size:13px", text: label }));
      res.devices.forEach(function (d) {
        wrap.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", null, [
            el("div", { style: "font-weight:650;color:var(--ink)", text: d.display_name || d.hostname }),
            el("div", { className: "oaw-meta", text: (d.remote_url || "").replace(/^https?:\/\//, "") + (d.access_role ? " · shared · " + d.access_role : " · owner") }),
          ]),
          el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "Connect", onClick: function () { onPick(d); } }),
        ]));
      });
    });
  }

  function mountBeamWindow(host, opts) {
    var o = opts || {};
    var handle = null;
    function pick(device) {
      if (handle) handle.destroy();
      handle = mountDesktopViewer(host, device, {
        onClose: function () { handle = null; showPicker(); },
        onOpenShell: o.onOpenShell,
      });
    }
    function showPicker() { renderDevicePicker(host, "Launch a live awbeam remote desktop:", pick, o.onOpenMesh); }
    if (o.device) pick(o.device); else showPicker();
    return { destroy: function () { if (handle) handle.destroy(); }, open: pick };
  }

  function mountTermWindow(host, opts) {
    var o = opts || {};
    var tabs = [];
    var activeId = "";
    var bar = el("div", { className: "oaw-br-tabs" });
    var body = el("div", { style: "flex:1;min-height:0;overflow:auto" });
    var root = el("div", { style: "display:flex;flex-direction:column;height:100%" }, [bar, body]);
    host.innerHTML = "";
    host.appendChild(root);
    var pickerHost = el("div");

    function renderBar() {
      bar.innerHTML = "";
      tabs.forEach(function (t) {
        bar.appendChild(el("button", {
          type: "button",
          className: "oaw-br-tab" + (t.id === activeId ? " is-on" : ""),
          onClick: function () { activeId = t.id; renderBody(); renderBar(); },
        }, [
          el("span", { text: "$_ " + (t.device.display_name || t.device.hostname) }),
          el("span", { className: "oaw-br-tab-x", text: "×", onClick: function (ev) { ev.stopPropagation(); closeTab(t); } }),
        ]));
      });
      bar.appendChild(el("button", { type: "button", className: "oaw-br-tab" + (activeId === "" ? " is-on" : ""), text: "+ PTY", onClick: function () { activeId = ""; renderBody(); renderBar(); } }));
    }

    function renderBody() {
      Array.prototype.slice.call(body.children).forEach(function (c) { c.hidden = true; });
      if (!activeId) {
        if (!pickerHost.parentNode) body.appendChild(pickerHost);
        pickerHost.hidden = false;
        renderDevicePicker(pickerHost, "Open a live awsh PTY tab on:", addTab, o.onOpenMesh);
        return;
      }
      var t = tabs.find(function (x) { return x.id === activeId; });
      if (t) t.host.hidden = false;
    }

    function addTab(device) {
      var t = { id: "pt_" + Math.random().toString(16).slice(2, 8), device: device, host: el("div", { style: "padding:8px" }) };
      body.appendChild(t.host);
      t.handle = mountLiveTerminal(t.host, device, {
        onClose: function () { closeTab(t); },
        onOpenDesktop: o.onOpenDesktop,
      });
      tabs.push(t);
      activeId = t.id;
      renderBar();
      renderBody();
    }

    function closeTab(t) {
      if (t.handle) t.handle.destroy();
      if (t.host.parentNode) t.host.parentNode.removeChild(t.host);
      tabs = tabs.filter(function (x) { return x.id !== t.id; });
      activeId = tabs.length ? tabs[tabs.length - 1].id : "";
      renderBar();
      renderBody();
    }

    renderBar();
    if (o.device) addTab(o.device); else renderBody();
    return { destroy: function () { tabs.forEach(function (t) { if (t.handle) t.handle.destroy(); }); }, open: addTab };
  }

  // ── 6. Private Notes & Scratchpad ───────────────────────────────────────────
  function mountNotes(host, opts) {
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var state = { notes: [], q: "", activeId: "", preview: false, status: "" };
    var search = el("input", { className: "oaw-in", placeholder: "Search notes…", "aria-label": "Search notes" });
    var newBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "+ New" });
    var list = el("div", { className: "oaw-pane-list" });
    var side = el("div", { className: "oaw-pane-side" }, [el("div", { className: "oaw-pane-head" }, [search, newBtn]), list]);
    var titleIn = el("input", { className: "oaw-in", placeholder: "Untitled note", "aria-label": "Note title" });
    var tagsIn = el("input", { className: "oaw-in", placeholder: "tags, comma, separated", "aria-label": "Note tags", style: "max-width:220px" });
    var previewBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Preview" });
    var delBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-danger oaw-btn-sm", text: "Delete" });
    var statusEl = el("span", { className: "oaw-meta" });
    var ta = el("textarea", { className: "oaw-ta", placeholder: "Write in Markdown… (autosaves)", "aria-label": "Note body" });
    var md = el("div", { className: "oaw-md", hidden: true });
    var empty = el("div", { className: "oaw-note", text: "Select a note or create a new one. " + (scope === "personal" ? "Private notes are visible only to you." : "Notes here are shared with " + scopeLabel(scope) + " members.") });
    var editor = el("div", { className: "oaw-pane-main" }, [
      el("div", { className: "oaw-pane-head", style: "flex-wrap:wrap" }, [titleIn, tagsIn, previewBtn, delBtn, statusEl]),
      ta,
      md,
    ]);
    var main = el("div", { className: "oaw-pane-main" }, [empty, editor]);
    host.innerHTML = "";
    host.appendChild(el("div", { className: "oaw-pane" }, [side, main]));

    function activeNote() { return state.notes.find(function (n) { return n.id === state.activeId; }) || null; }

    function renderList() {
      list.innerHTML = "";
      var q = state.q.toLowerCase();
      var items = state.notes.filter(function (n) {
        if (!q) return true;
        return (n.title + " " + n.body + " " + (n.tags || []).join(" ")).toLowerCase().indexOf(q) >= 0;
      });
      if (!items.length) list.appendChild(el("div", { className: "oaw-meta", style: "padding:8px", text: state.notes.length ? "No matches." : "No notes yet." }));
      items.forEach(function (n) {
        list.appendChild(el("button", {
          type: "button",
          className: "oaw-pane-item" + (n.id === state.activeId ? " is-on" : ""),
          onClick: function () { saveNow(); state.activeId = n.id; renderEditor(); renderList(); },
        }, [n.title || "Untitled", el("small", { text: fmtTime(n.updated_at) + ((n.tags || []).length ? " · #" + n.tags.join(" #") : "") })]));
      });
    }

    function renderEditor() {
      var n = activeNote();
      empty.hidden = Boolean(n);
      editor.hidden = !n;
      if (!n) return;
      titleIn.value = n.title || "";
      tagsIn.value = (n.tags || []).join(", ");
      ta.value = n.body || "";
      renderPreview();
      statusEl.textContent = state.status || ("Updated " + fmtTime(n.updated_at));
    }

    function renderPreview() {
      ta.hidden = state.preview;
      md.hidden = !state.preview;
      previewBtn.textContent = state.preview ? "Edit" : "Preview";
      if (state.preview) {
        var mdApi = window.OpenAWMarkdown;
        if (mdApi && typeof mdApi.render === "function") md.innerHTML = mdApi.render(ta.value || "");
        else md.textContent = ta.value || "";
      }
    }

    var pending = null;
    var autosave = debounce(function () { saveNow(); }, 700);
    function saveNow() {
      autosave.cancel();
      var n = activeNote();
      if (!n || !pending) return;
      var patch = pending;
      pending = null;
      statusEl.textContent = "Saving…";
      apiRaw("/api/os/notes/" + encodeURIComponent(n.id), { method: "PATCH", body: JSON.stringify(patch) }).then(function (r) {
        if (!alive) return;
        if (r.ok && r.data.note) {
          Object.assign(n, r.data.note);
          state.status = "Saved " + fmtTime(n.updated_at);
          renderList();
        } else {
          state.status = "Save failed: " + errMsg(r);
        }
        statusEl.textContent = state.status;
      });
    }
    function markDirty() {
      var n = activeNote();
      if (!n) return;
      n.title = titleIn.value;
      n.body = ta.value;
      n.tags = tagsIn.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 12);
      pending = { title: n.title, body: n.body, tags: n.tags };
      statusEl.textContent = "Editing…";
      autosave();
    }
    titleIn.addEventListener("input", markDirty);
    tagsIn.addEventListener("input", markDirty);
    ta.addEventListener("input", markDirty);
    titleIn.addEventListener("blur", saveNow);
    ta.addEventListener("blur", saveNow);
    previewBtn.addEventListener("click", function () { state.preview = !state.preview; renderPreview(); });
    search.addEventListener("input", function () { state.q = search.value; renderList(); });
    newBtn.addEventListener("click", async function () {
      saveNow();
      var r = await apiRaw("/api/os/notes", { method: "POST", body: JSON.stringify({ scope: scope, title: "Untitled", body: "", tags: [] }) });
      if (!r.ok || !r.data.note) { statusEl.textContent = errMsg(r, "Could not create note"); if (o.onToast) o.onToast(errMsg(r, "Could not create note")); return; }
      state.notes.unshift(r.data.note);
      state.activeId = r.data.note.id;
      state.preview = false;
      renderList();
      renderEditor();
      titleIn.focus();
      titleIn.select();
    });
    delBtn.addEventListener("click", async function () {
      var n = activeNote();
      if (!n) return;
      var r = await apiRaw("/api/os/notes/" + encodeURIComponent(n.id), { method: "DELETE" });
      if (!r.ok) { statusEl.textContent = errMsg(r, "Delete failed"); return; }
      state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
      state.activeId = state.notes.length ? state.notes[0].id : "";
      renderList();
      renderEditor();
    });

    apiRaw("/api/os/notes?" + scopeQs(scope)).then(function (r) {
      if (!alive) return;
      if (!r.ok) { empty.textContent = r.status === 401 ? "Sign in to use Private Notes." : errMsg(r, "Unable to load notes"); empty.className = "oaw-note is-warn"; renderEditor(); return; }
      state.notes = Array.isArray(r.data.notes) ? r.data.notes : [];
      if (state.notes.length) state.activeId = state.notes[0].id;
      renderList();
      renderEditor();
    });
    renderList();
    renderEditor();
    return { destroy: function () { saveNow(); alive = false; } };
  }

  // ── 7. Private AI Assistant / AitherChat (sovereign AitherZeal + RAG + Sense + OpenAI API) ──
  function mountAiChat(host, opts) {
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var state = {
      threads: [],
      activeId: "",
      messages: [],
      sending: false,
      useRag: true,
      useSense: false,
      models: [
        { id: "aither-auto", label: "Aither Auto (Fastest Sovereign · Free)" },
        { id: "aitherzeal-35b", label: "AitherZeal 35B v3 (Flagship Coding & 1M Context)" },
        { id: "aitherzeal-35b-engineer-mixed", label: "AitherZeal 35B Engineer (Coding & Tools)" },
        { id: "bonsai2.5-27b", label: "Bonsai 2.5 27B (Ternary Local)" },
        { id: "superintelligence-1", label: "Superintelligence 1 (Fast Local)" },
      ],
      model: "aither-auto",
      showApi: false,
      keys: [],
      freshToken: "",
      openaiBase: (window.location ? window.location.origin : "https://www.openaw.org") + "/api/chat/v1",
      mcpUrl: (window.location ? window.location.origin : "https://www.openaw.org") + "/api/chat/mcp",
    };
    var newBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "+ New chat" });
    var modelSel = el("select", { className: "oaw-in", style: "width:auto;min-width:210px;padding:4px 8px;font-size:12px;background:var(--bg-surface,var(--sheet));color:var(--text-primary,var(--ink))", "aria-label": "Sovereign model" });
    function modelIdOf(m) { return typeof m === "string" ? m : String((m && m.id) || ""); }
    function modelLabelOf(m) { return typeof m === "string" ? m : String((m && (m.label || m.id)) || ""); }
    function rebuildModelOpts() {
      modelSel.innerHTML = "";
      state.models.forEach(function (m) {
        var id = modelIdOf(m);
        if (!id) return;
        var opt = el("option", { value: id, text: modelLabelOf(m), style: "background:var(--bg-surface,var(--sheet));color:var(--text-primary,var(--ink))" });
        if (id === state.model) opt.selected = true;
        modelSel.appendChild(opt);
      });
    }
    rebuildModelOpts();
    modelSel.addEventListener("change", function () { state.model = modelSel.value || modelIdOf(state.models[0]) || "aither-auto"; });

    var ragBtn = el("button", {
      type: "button",
      className: "oaw-rag-toggle is-on",
      "aria-pressed": "true",
      title: "Ground replies with cited context from your scoped AitherNexus knowledge base",
      text: "◈ Nexus RAG: ON",
    });
    ragBtn.addEventListener("click", function () {
      state.useRag = !state.useRag;
      ragBtn.classList.toggle("is-on", state.useRag);
      ragBtn.setAttribute("aria-pressed", state.useRag ? "true" : "false");
      ragBtn.textContent = state.useRag ? "◈ Nexus RAG: ON" : "◈ Nexus RAG: OFF";
    });

    var senseBtn = el("button", {
      type: "button",
      className: "oaw-rag-toggle",
      "aria-pressed": "false",
      title: "Inject live tenant AitherSense affect, pain, and circuit context into replies",
      text: "◉ Sense: OFF",
    });
    senseBtn.addEventListener("click", function () {
      state.useSense = !state.useSense;
      senseBtn.classList.toggle("is-on", state.useSense);
      senseBtn.setAttribute("aria-pressed", state.useSense ? "true" : "false");
      senseBtn.textContent = state.useSense ? "◉ Sense: ON" : "◉ Sense: OFF";
    });

    var apiBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-sm", "aria-expanded": "false", text: "OpenAI API & MCP" });
    var apiDrawer = el("div", { className: "oaw-vault-sec", hidden: true, style: "margin:0 8px 8px" });
    var list = el("div", { className: "oaw-pane-list" });
    var side = el("div", { className: "oaw-pane-side" }, [el("div", { className: "oaw-pane-head" }, [el("span", { style: "flex:1;font-weight:700;font-size:12.5px", text: "AitherChat · " + scopeLabel(scope) }), newBtn]), list]);
    var log = el("div", { className: "oaw-chat-log", role: "log", "aria-live": "polite" });
    var input = el("textarea", { className: "oaw-in", placeholder: "Ask your sovereign AitherZeal assistant… (Enter to send, Shift+Enter for newline)", "aria-label": "Message" });
    var sendBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-pri", text: "Send" });
    var main = el("div", { className: "oaw-pane-main" }, [
      el("div", { className: "oaw-note", style: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap" }, [
        el("span", { text: "Sovereign local GPU (free · " + (scope === "personal" ? "private to you" : scopeLabel(scope)) + "). Honest degraded notice if offline." }),
        el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" }, [modelSel, ragBtn, senseBtn, apiBtn]),
      ]),
      apiDrawer,
      log,
      el("div", { className: "oaw-chat-compose" }, [input, sendBtn]),
    ]);
    host.innerHTML = "";
    host.appendChild(el("div", { className: "oaw-pane" }, [side, main]));

    function renderApiDrawer() {
      apiDrawer.hidden = !state.showApi;
      if (!state.showApi) return;
      apiDrawer.innerHTML = "";
      var keyIn = el("input", { className: "oaw-in", placeholder: "Key label (e.g. Cursor / Python SDK)", style: "flex:1;min-width:160px" });
      var mintBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "+ Mint awch_ Key",
        onClick: async function () {
          var r = await apiRaw("/api/chat/keys", { method: "POST", body: JSON.stringify({ scope: scope, name: keyIn.value.trim() || "AitherChat Key" }) });
          if (!r.ok) { if (o.onToast) o.onToast(errMsg(r, "Key creation failed")); return; }
          state.freshToken = r.data.token || "";
          if (r.data.key) state.keys.unshift(r.data.key);
          renderApiDrawer();
        },
      });
      apiDrawer.appendChild(el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px" }, [
        el("strong", { style: "color:var(--ink)", text: "OpenAI-Compatible Endpoint & MCP (" + scopeLabel(scope) + ")" }),
        keyIn,
        mintBtn,
      ]));
      if (state.freshToken) {
        apiDrawer.appendChild(el("div", { className: "oaw-note", style: "margin-bottom:8px" }, [
          el("div", { style: "font-weight:700;margin-bottom:4px", text: "Copy this awch_ key now (shown once):" }),
          el("div", { style: "display:flex;gap:6px;align-items:center" }, [
            el("code", { className: "oaw-code", style: "flex:1;margin:0", text: state.freshToken }),
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy", onClick: function () { copyText(state.freshToken); if (o.onToast) o.onToast("Copied awch_ key"); } }),
          ]),
        ]));
      }
      var tokSample = state.freshToken || "awch_YOUR_SCOPED_KEY";
      var snippet = "curl -sS " + state.openaiBase + "/chat/completions \\\n  -H \"Authorization: Bearer " + tokSample + "\" \\\n  -H \"Content-Type: application/json\" \\\n  -d '{\"model\":\"" + state.model + "\",\"use_nexus_rag\":true,\"use_sense\":true,\"messages\":[{\"role\":\"user\",\"content\":\"Hello\"}]}'";
      apiDrawer.appendChild(el("pre", { className: "oaw-code", text: snippet }));
      apiDrawer.appendChild(el("div", { className: "oaw-meta", style: "margin-top:6px", text: "OpenAI Base URL: " + state.openaiBase + " · MCP: " + state.mcpUrl }));
      if (state.keys.length) {
        state.keys.forEach(function (k) {
          apiDrawer.appendChild(el("div", { className: "oaw-vault-row", style: "margin-top:6px" }, [
            el("div", { style: "flex:1" }, [
              el("strong", { text: k.name + " (" + k.key_prefix + "…)" }),
              el("div", { className: "oaw-meta", text: "Created " + fmtTime(k.created_at) + (k.last_used_at ? " · Last used " + fmtTime(k.last_used_at) : "") }),
            ]),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-danger oaw-btn-sm",
              text: "Revoke",
              onClick: async function () {
                var r = await apiRaw("/api/chat/keys/" + encodeURIComponent(k.id), { method: "DELETE" });
                if (r.ok) { state.keys = state.keys.filter(function (x) { return x.id !== k.id; }); renderApiDrawer(); }
              },
            }),
          ]));
        });
      }
    }

    apiBtn.addEventListener("click", async function () {
      state.showApi = !state.showApi;
      apiBtn.setAttribute("aria-expanded", state.showApi ? "true" : "false");
      if (state.showApi) {
        var kr = await apiRaw("/api/chat/keys?" + scopeQs(scope));
        if (alive && kr.ok && Array.isArray(kr.data.keys)) state.keys = kr.data.keys;
      }
      renderApiDrawer();
    });

    function renderThreads() {
      list.innerHTML = "";
      if (!state.threads.length) list.appendChild(el("div", { className: "oaw-meta", style: "padding:8px", text: "No threads yet. Pick a starter or type below." }));
      state.threads.forEach(function (t) {
        list.appendChild(el("button", {
          type: "button",
          className: "oaw-pane-item" + (t.id === state.activeId ? " is-on" : ""),
          onClick: function () { selectThread(t.id); },
        }, [t.title || "Untitled chat", el("small", { text: fmtTime(t.updated_at) })]));
      });
    }

    var CHAT_STARTERS = [
      "Summarize my recent notes and open tasks",
      "Draft a concise architecture brief with risks",
      "Help me write a clean test plan for my current feature",
    ];

    function renderLog() {
      log.innerHTML = "";
      if (!state.messages.length) {
        log.appendChild(el("div", { className: "oaw-chat-empty" }, [
          el("h4", { text: "Sovereign AitherChat ready" }),
          el("p", { text: "Ask anything using AitherZeal 35B v3 or Bonsai 2.5 27B. Toggle Nexus RAG above to cite your workspace docs." }),
          el("div", { className: "oaw-chat-starters" }, CHAT_STARTERS.map(function (prompt) {
            return el("button", {
              type: "button",
              className: "oaw-chat-starter",
              text: prompt,
              onClick: function () {
                input.value = prompt;
                input.focus();
              },
            });
          })),
        ]));
      }
      state.messages.forEach(function (m) {
        var cls = m.role === "user" ? "is-user" : m.role === "assistant" ? "is-assistant" : "is-sys";
        var node = el("div", { className: "oaw-chat-msg " + cls, text: m.content || "" });
        if (m.model) {
          var metaParts = [m.model];
          if (m.citations && m.citations.length) metaParts.push(m.citations.length + " Nexus citation(s)");
          if (m.sense_applied) metaParts.push("Sense grounded");
          node.appendChild(el("div", { className: "oaw-meta", style: "margin-top:4px", text: metaParts.join(" · ") }));
        }
        if (Array.isArray(m.citations) && m.citations.length) {
          node.appendChild(el("div", { className: "oaw-nx-cites" }, m.citations.map(function (c, idx) {
            var label = "[" + (c.index || (idx + 1)) + "] " + (c.title || c.doc_id || "Source") + (c.collection ? " · " + c.collection : "");
            if (c.source_url && /^https?:\/\//i.test(c.source_url)) {
              return el("a", { className: "oaw-nx-cite", href: c.source_url, target: "_blank", rel: "noopener noreferrer", title: c.snippet || label, text: label + " ↗" });
            }
            return el("button", {
              type: "button",
              className: "oaw-nx-cite",
              title: c.snippet || label,
              text: label,
              onClick: function () { if (typeof o.onOpenNexus === "function") o.onOpenNexus(c.collection || ""); },
            });
          })));
        }
        log.appendChild(node);
      });
      log.scrollTop = log.scrollHeight;
      sendBtn.disabled = state.sending;
      sendBtn.textContent = state.sending ? "Thinking…" : "Send";
    }

    async function selectThread(id) {
      state.activeId = id;
      renderThreads();
      var r = await apiRaw("/api/os/chat/threads/" + encodeURIComponent(id));
      if (!alive || state.activeId !== id) return;
      state.messages = r.ok ? (r.data.messages || []) : [{ role: "sys", content: errMsg(r, "Unable to load thread") }];
      renderLog();
    }

    async function ensureThread(firstText) {
      if (state.activeId) return state.activeId;
      var r = await apiRaw("/api/os/chat/threads", { method: "POST", body: JSON.stringify({ scope: scope, title: String(firstText || "New chat").slice(0, 60) }) });
      if (!r.ok || !r.data.thread) throw new Error(errMsg(r, "Could not create thread"));
      state.threads.unshift(r.data.thread);
      state.activeId = r.data.thread.id;
      renderThreads();
      return state.activeId;
    }

    async function send() {
      var text = input.value.trim();
      if (!text || state.sending) return;
      state.sending = true;
      input.value = "";
      state.messages.push({ role: "user", content: text });
      renderLog();
      try {
        var tid = await ensureThread(text);
        var r = await apiRaw("/api/os/chat/threads/" + encodeURIComponent(tid) + "/messages", {
          method: "POST",
          body: JSON.stringify({ content: text, model: state.model, use_nexus_rag: Boolean(state.useRag), use_sense: Boolean(state.useSense) }),
        });
        if (r.ok && r.data.message) {
          var msgObj = Object.assign({}, r.data.message);
          if (Array.isArray(r.data.citations) && r.data.citations.length && !msgObj.citations) msgObj.citations = r.data.citations;
          if (r.data.sense_applied) msgObj.sense_applied = true;
          state.messages.push(msgObj);
        } else if (errCode(r) === "edge_unavailable" || errCode(r) === "edge_not_configured") {
          state.messages.push({ role: "sys", content: "Sovereign AitherZeal edge is offline (" + errMsg(r) + "). Your message was saved; no reply was generated." });
        } else {
          state.messages.push({ role: "sys", content: errMsg(r, "Message failed") });
        }
      } catch (err) {
        state.messages.push({ role: "sys", content: (err && err.message) || "Message failed" });
      }
      state.sending = false;
      renderLog();
    }

    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); send(); }
    });
    sendBtn.addEventListener("click", send);
    newBtn.addEventListener("click", function () { state.activeId = ""; state.messages = []; renderThreads(); renderLog(); input.focus(); });

    apiRaw("/api/chat/config?" + scopeQs(scope)).then(function (cr) {
      if (!alive || !cr.ok || !cr.data) return;
      if (Array.isArray(cr.data.models) && cr.data.models.length) {
        state.models = cr.data.models;
        if (cr.data.default_model) state.model = cr.data.default_model;
        rebuildModelOpts();
      }
      if (cr.data.openai_base_url) state.openaiBase = cr.data.openai_base_url;
      if (cr.data.mcp_url) state.mcpUrl = cr.data.mcp_url;
    });

    apiRaw("/api/os/chat/threads?" + scopeQs(scope)).then(function (r) {
      if (!alive) return;
      if (!r.ok) { state.messages = [{ role: "sys", content: r.status === 401 ? "Sign in to use AitherChat." : errMsg(r, "Unable to load threads") }]; renderLog(); return; }
      state.threads = r.data.threads || [];
      renderThreads();
      if (state.threads.length) selectThread(state.threads[0].id); else renderLog();
    });
    renderThreads();
    renderLog();
    return { destroy: function () { alive = false; } };
  }

  // ── 8. Personal Vault & Mesh Control ────────────────────────────────────────
  function mountVault(host, opts) {
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var root = el("div", { className: "oaw-vault" });
    host.innerHTML = "";
    host.appendChild(root);
    var state = { items: [], devices: [], grants: [], trusts: [], shareByGrant: {}, notice: "" };

    var kindSel = el("select", { className: "oaw-in", "aria-label": "Item kind" }, [el("option", { value: "link", text: "Link" }), el("option", { value: "snippet", text: "Snippet" })]);
    var titleIn = el("input", { className: "oaw-in", placeholder: "Title", "aria-label": "Title" });
    var valIn = el("input", { className: "oaw-in", placeholder: "https://… or env-free snippet", "aria-label": "URL or snippet" });
    var addBtn = el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "Pin" });
    var vaultList = el("div");
    var meshBody = el("div");
    var noticeEl = el("div", { className: "oaw-note", hidden: true });

    root.appendChild(noticeEl);
    root.appendChild(el("section", { className: "oaw-vault-sec" }, [
      el("h4", null, ["Pinned Links & Snippets", el("span", { className: "oaw-pill " + (scope === "personal" ? "oaw-pill-ok" : ""), text: scopeLabel(scope) })]),
      el("div", { className: "oaw-vault-form" }, [kindSel, titleIn, valIn, addBtn]),
      el("div", { className: "oaw-meta", style: "margin-bottom:6px", text: "Never store secrets here — content that looks like keys, tokens, or passwords is rejected." }),
      vaultList,
    ]));
    root.appendChild(el("section", { className: "oaw-vault-sec" }, [
      el("h4", null, ["Mesh Control", el("span", { className: "oaw-pill oaw-pill-muted", text: "Your devices · grants · trusts" })]),
      meshBody,
    ]));

    function setNotice(txt, isErr) {
      noticeEl.hidden = !txt;
      noticeEl.textContent = txt || "";
      noticeEl.className = "oaw-note" + (isErr ? " is-err" : "");
    }

    function renderVault() {
      vaultList.innerHTML = "";
      if (!state.items.length) { vaultList.appendChild(el("div", { className: "oaw-meta", text: "Nothing pinned yet." })); return; }
      state.items.forEach(function (it) {
        vaultList.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "min-width:0;flex:1" }, [
            el("div", { style: "font-weight:650;color:var(--ink)", text: (it.kind === "snippet" ? "✎ " : "↗ ") + (it.title || it.url || "Untitled") }),
            it.kind === "link" && it.url ? el("div", { className: "oaw-meta", text: it.url }) : null,
            it.kind === "snippet" && it.body ? el("pre", { className: "oaw-code", text: it.body }) : null,
          ]),
          el("div", { style: "display:flex;gap:6px" }, [
            it.kind === "link" && it.url ? el("a", { className: "oaw-btn oaw-btn-sm", href: it.url, target: "_blank", rel: "noopener noreferrer", text: "Open ↗" }) : null,
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy", onClick: function () { copyText(it.kind === "link" ? it.url : it.body); setNotice("Copied " + (it.title || "item") + ".", false); } }),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-danger oaw-btn-sm",
              text: "Remove",
              onClick: async function () {
                var r = await apiRaw("/api/os/vault/" + encodeURIComponent(it.id), { method: "DELETE" });
                if (!r.ok) { setNotice(errMsg(r, "Remove failed"), true); return; }
                state.items = state.items.filter(function (x) { return x.id !== it.id; });
                renderVault();
              },
            }),
          ]),
        ]));
      });
    }

    function renderMesh() {
      meshBody.innerHTML = "";
      meshBody.appendChild(el("div", { className: "oaw-meta", style: "margin-bottom:4px", text: "Devices (" + state.devices.length + ")" }));
      if (!state.devices.length) meshBody.appendChild(el("div", { className: "oaw-meta", text: "No enrolled devices." }));
      state.devices.slice(0, 12).forEach(function (d) {
        meshBody.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", null, [
            el("span", { style: "font-weight:650;color:var(--ink)", text: d.display_name || d.hostname }),
            " ",
            el("span", { className: "oaw-pill " + (d.status === "online" ? "oaw-pill-ok" : "oaw-pill-muted"), text: d.status || "online" }),
            d.mesh_ip ? el("span", { className: "oaw-meta", text: "  " + d.mesh_ip }) : null,
          ]),
          d.remote_url && o.onOpenDevice ? el("div", { style: "display:flex;gap:6px" }, [
            el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "▣ Desktop", onClick: function () { o.onOpenDevice(d, "beam"); } }),
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "$_ Shell", onClick: function () { o.onOpenDevice(d, "term"); } }),
          ]) : null,
        ]));
      });
      meshBody.appendChild(el("div", { className: "oaw-meta", style: "margin:10px 0 4px", text: "Grants (" + state.grants.length + ")" }));
      if (!state.grants.length) meshBody.appendChild(el("div", { className: "oaw-meta", text: "No device grants." }));
      state.grants.slice(0, 10).forEach(function (g) {
        var share = state.shareByGrant[g.id];
        meshBody.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "min-width:0;flex:1" }, [
            el("span", { style: "font-weight:650;color:var(--ink)", text: g.label || g.acl_tag }),
            " ",
            el("span", { className: "oaw-pill " + (g.status === "active" ? "oaw-pill-ok" : "oaw-pill-bad"), text: g.status }),
            el("div", { className: "oaw-meta", text: (g.grantee_login ? "@" + g.grantee_login : "link holder") + " · " + g.role + " · " + (g.device_ids || []).length + " device(s)" }),
            share ? el("pre", { className: "oaw-code", text: share }) : null,
          ]),
          g.status === "active" ? el("div", { style: "display:flex;gap:6px" }, [
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-sm",
              text: share ? "Copy link" : "1-click /mesh/join",
              onClick: async function () {
                if (share) { copyText(share); setNotice("Copied /mesh/join link.", false); return; }
                var r = await apiRaw("/api/mesh/shares", { method: "POST", body: JSON.stringify({ grant_id: g.id, max_uses: 1, expires_in_hours: 24 }) });
                if (!r.ok) { setNotice(errMsg(r, "Could not mint share link"), true); return; }
                state.shareByGrant[g.id] = r.data.share_url;
                copyText(r.data.share_url);
                setNotice("Minted single-use 24h /mesh/join link and copied it.", false);
                renderMesh();
              },
            }),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-danger oaw-btn-sm",
              text: "Revoke",
              onClick: async function () {
                var r = await apiRaw("/api/mesh/grants/" + encodeURIComponent(g.id) + "/revoke", { method: "POST", body: "{}" });
                if (!r.ok) { setNotice(errMsg(r, "Revoke failed"), true); return; }
                g.status = "revoked";
                setNotice("Revoked " + (g.label || g.acl_tag) + " and all of its share links.", false);
                renderMesh();
              },
            }),
          ]) : null,
        ]));
      });
      meshBody.appendChild(el("div", { className: "oaw-meta", style: "margin:10px 0 4px", text: "One-way trusts (" + state.trusts.length + ")" }));
      if (!state.trusts.length) meshBody.appendChild(el("div", { className: "oaw-meta", text: "No sovereign trusts." }));
      state.trusts.slice(0, 8).forEach(function (t) {
        meshBody.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", null, [
            el("span", { style: "font-weight:650;color:var(--ink)", text: t.label }),
            " ",
            el("span", { className: "oaw-pill " + (t.status === "active" ? "oaw-pill-ok" : "oaw-pill-bad"), text: t.status }),
          ]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm " + (t.killswitch_active ? "" : "oaw-btn-danger"),
            text: t.killswitch_active ? "Release kill-switch" : "Engage kill-switch",
            onClick: async function () {
              var r = await apiRaw("/api/mesh/trusts/" + encodeURIComponent(t.id) + "/killswitch", { method: "POST", body: JSON.stringify({ active: !t.killswitch_active }) });
              if (!r.ok) { setNotice(errMsg(r, "Kill-switch toggle failed"), true); return; }
              Object.assign(t, r.data.trust || {});
              renderMesh();
            },
          }),
        ]));
      });
    }

    addBtn.addEventListener("click", async function () {
      var kind = kindSel.value;
      var val = valIn.value.trim();
      if (!val) return;
      var payload = { scope: scope, kind: kind, title: titleIn.value.trim() || val.slice(0, 60) };
      if (kind === "link") payload.url = /^https?:\/\//i.test(val) ? val : "https://" + val;
      else payload.body = val;
      var r = await apiRaw("/api/os/vault", { method: "POST", body: JSON.stringify(payload) });
      if (!r.ok) { setNotice(errCode(r) === "secret_like_content" ? "Rejected: that looks like a secret. Keep secrets in AitherSecrets, not the Vault." : errMsg(r, "Could not pin item"), true); return; }
      if (r.data.item) state.items.unshift(r.data.item);
      titleIn.value = "";
      valIn.value = "";
      setNotice("", false);
      renderVault();
    });

    Promise.all([
      apiRaw("/api/os/vault?" + scopeQs(scope)),
      apiRaw("/api/mesh/devices?sync=0"),
      apiRaw("/api/mesh/grants"),
      apiRaw("/api/mesh/trusts"),
    ]).then(function (res) {
      if (!alive) return;
      if (res[0].ok) state.items = res[0].data.items || [];
      else setNotice(res[0].status === 401 ? "Sign in to use your Vault & Mesh Control." : errMsg(res[0], "Unable to load vault"), true);
      state.devices = res[1].ok ? (res[1].data.devices || []) : [];
      state.grants = res[2].ok ? (res[2].data.grants || []) : [];
      state.trusts = res[3].ok ? (res[3].data.trusts || []) : [];
      renderVault();
      renderMesh();
    });
    renderVault();
    renderMesh();
    return { destroy: function () { alive = false; } };
  }

  // ── 8b. AitherNexus Panel (OpenAWNexusPanel — Search, Ingest, Collections, API & MCP) ──
  function mountNexus(host, opts) {
    if (!host) return { destroy: function () {} };
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var state = {
      tab: "search",
      cfg: null,
      collections: [],
      results: [],
      keys: [],
      lastMintedToken: "",
      query: "",
      filterCol: o.initialCollection || "",
      notice: "",
      noticeErr: false,
      busy: false,
    };

    var root = el("div", { className: "oaw-nx", "data-nexus-scope": scope });
    var bar = el("div", { className: "oaw-nx-bar" });
    var body = el("div", { className: "oaw-nx-body" });
    root.appendChild(bar);
    root.appendChild(body);
    host.innerHTML = "";
    host.appendChild(root);

    function setNotice(txt, isErr) {
      state.notice = txt || "";
      state.noticeErr = Boolean(isErr);
      render();
    }

    async function loadAll() {
      var res = await Promise.all([
        apiRaw("/api/nexus/config?" + scopeQs(scope)),
        apiRaw("/api/nexus/keys?" + scopeQs(scope)),
      ]);
      if (!alive) return;
      if (res[0].ok) {
        state.cfg = res[0].data;
        state.collections = Array.isArray(res[0].data.collections) ? res[0].data.collections : [];
      } else {
        state.notice = res[0].status === 401 ? "Sign in to use AitherNexus." : errMsg(res[0], "Unable to load AitherNexus");
        state.noticeErr = true;
      }
      if (res[1].ok) state.keys = Array.isArray(res[1].data.keys) ? res[1].data.keys : [];
      render();
    }

    function renderBar() {
      bar.innerHTML = "";
      var tabs = [
        ["search", "Search"],
        ["ingest", "Ingest"],
        ["collections", "Collections (" + state.collections.length + ")"],
        ["api", "API & MCP (" + state.keys.length + ")"],
      ];
      bar.appendChild(el("div", { className: "oaw-nx-tabs" }, tabs.map(function (pair) {
        return el("button", {
          type: "button",
          className: "oaw-nx-tab" + (state.tab === pair[0] ? " is-on" : ""),
          text: pair[1],
          onClick: function () { state.tab = pair[0]; render(); },
        });
      })));
      var embedPill = null;
      if (state.cfg) {
        embedPill = state.cfg.embedding_live
          ? el("span", { className: "oaw-pill oaw-pill-ok", text: (state.cfg.embedding_model || "aither-omni-embed") + " · " + (state.cfg.embedding_dim || 1024) + "d" })
          : el("span", { className: "oaw-pill oaw-pill-muted", text: "lexical-fallback" });
      }
      bar.appendChild(el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" }, [
        el("span", { className: "oaw-pill " + (scope === "personal" ? "oaw-pill-ok" : ""), text: scopeLabel(scope) }),
        embedPill,
        state.cfg && state.cfg.tenant_id ? el("span", { className: "oaw-pill oaw-pill-muted", text: state.cfg.tenant_id }) : null,
        el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "↻ Refresh", onClick: loadAll }),
      ]));
    }

    function renderSearch() {
      var qIn = el("input", { className: "oaw-in", value: state.query, placeholder: "Semantic search across your isolated AitherNexus collections…", "aria-label": "Nexus search query" });
      var colIn = el("input", { className: "oaw-in", value: state.filterCol, placeholder: "All collections (optional filter)", style: "max-width:210px", "aria-label": "Collection filter" });
      var runSearch = async function () {
        var q = qIn.value.trim();
        state.query = q;
        state.filterCol = colIn.value.trim().toLowerCase();
        if (!q) return;
        state.busy = true;
        render();
        var payload = { scope: scope, query: q, limit: 12 };
        if (state.filterCol) payload.collection = state.filterCol;
        var r = await apiRaw("/api/nexus/search", { method: "POST", body: JSON.stringify(payload) });
        state.busy = false;
        if (!r.ok) { setNotice(errMsg(r, "Search failed"), true); return; }
        state.results = Array.isArray(r.data.results) ? r.data.results : [];
        setNotice("Found " + state.results.length + " semantic hit(s).", false);
      };
      qIn.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); runSearch(); } });
      body.appendChild(el("div", { className: "oaw-nx-row" }, [
        el("div", { style: "flex:1;min-width:200px" }, [qIn]),
        colIn,
        el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", disabled: state.busy, text: state.busy ? "Searching…" : "Search", onClick: runSearch }),
      ]));
      if (!state.results.length) {
        body.appendChild(el("div", { className: "oaw-meta", text: state.query ? "No hits matched that query." : "Enter a query above, or switch to Ingest / Sync Notes & Vault to add documents." }));
        return;
      }
      state.results.forEach(function (hit) {
        body.appendChild(el("div", { className: "oaw-nx-card" }, [
          el("div", { className: "oaw-nx-row" }, [
            el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" }, [
              el("strong", { style: "font-size:13px;color:var(--ink)", text: hit.title || hit.doc_id }),
              el("span", { className: "oaw-pill oaw-pill-muted", text: hit.collection || "default" }),
              hit.score !== undefined ? el("span", { className: "oaw-pill oaw-pill-ok", text: "score " + Number(hit.score).toFixed(2) }) : null,
            ]),
            el("div", { style: "display:flex;gap:6px" }, [
              hit.source_url && /^https?:\/\//i.test(hit.source_url) ? el("a", { className: "oaw-btn oaw-btn-sm", href: hit.source_url, target: "_blank", rel: "noopener noreferrer", text: "Source ↗" }) : null,
              el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-danger oaw-btn-sm",
                text: "Delete",
                onClick: async function () {
                  var r = await apiRaw("/api/nexus/documents/" + encodeURIComponent(hit.collection || "default") + "/" + encodeURIComponent(hit.doc_id) + "?" + scopeQs(scope), { method: "DELETE" });
                  if (!r.ok) { setNotice(errMsg(r, "Delete failed"), true); return; }
                  state.results = state.results.filter(function (x) { return !(x.doc_id === hit.doc_id && x.collection === hit.collection); });
                  setNotice("Deleted " + hit.doc_id, false);
                },
              }),
            ]),
          ]),
          el("div", { style: "font-size:12.5px;line-height:1.5;color:var(--ink-2,var(--ink));white-space:pre-wrap", text: hit.snippet || "" }),
        ]));
      });
    }

    function renderIngest() {
      var tIn = el("input", { className: "oaw-in", placeholder: "Document title" });
      var cIn = el("input", { className: "oaw-in", value: state.filterCol || "default", placeholder: "Collection (e.g. default, workstation)" });
      var tagsIn = el("input", { className: "oaw-in", placeholder: "Tags (comma-separated)" });
      var urlIn = el("input", { className: "oaw-in", placeholder: "Source URL (optional)" });
      var txtIn = el("textarea", { className: "oaw-in", style: "min-height:140px;font-family:var(--mono,monospace)", placeholder: "Paste Markdown or plain text to index into AitherNexus…" });
      body.appendChild(el("div", { className: "oaw-nx-card" }, [
        el("div", { className: "oaw-nx-row" }, [
          el("strong", { text: "Sync Existing AitherOS Online Notes & Vault" }),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri oaw-btn-sm",
            disabled: state.busy,
            text: state.busy ? "Syncing…" : "↻ Sync Notes & Vault",
            onClick: async function () {
              state.busy = true;
              render();
              var r = await apiRaw("/api/nexus/sync-os", { method: "POST", body: JSON.stringify({ scope: scope }) });
              state.busy = false;
              if (!r.ok) { setNotice(errMsg(r, "Sync failed"), true); return; }
              setNotice("Synced " + r.data.synced_notes + " notes & " + r.data.synced_vault + " vault items into collection '" + r.data.collection + "'.", false);
              loadAll();
            },
          }),
        ]),
        el("div", { className: "oaw-meta", text: "Indexes your scoped Notes and Vault snippets into collection 'workstation' so AI Chat RAG & MCP can cite them." }),
      ]));
      body.appendChild(el("div", { className: "oaw-nx-card" }, [
        el("strong", { text: "Ingest Document" }),
        el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px" }, [tIn, cIn, tagsIn, urlIn]),
        txtIn,
        el("div", { className: "oaw-nx-row" }, [
          el("span", { className: "oaw-meta", text: "Max 512 KB · Strictly isolated to " + ((state.cfg && state.cfg.tenant_id) || scopeLabel(scope)) }),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri oaw-btn-sm",
            disabled: state.busy,
            text: "Ingest Document",
            onClick: async function () {
              if (!txtIn.value.trim()) { setNotice("Document content is required.", true); return; }
              state.busy = true;
              render();
              var tags = tagsIn.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
              var r = await apiRaw("/api/nexus/ingest", {
                method: "POST",
                body: JSON.stringify({ scope: scope, collection: cIn.value.trim() || "default", title: tIn.value.trim() || "Untitled", content: txtIn.value, source_url: urlIn.value.trim(), tags: tags }),
              });
              state.busy = false;
              if (!r.ok) { setNotice(errMsg(r, "Ingest failed"), true); return; }
              setNotice("Ingested doc " + r.data.doc_id + " into '" + r.data.collection + "' (" + r.data.chunks + " chunks).", false);
              loadAll();
            },
          }),
        ]),
      ]));
    }

    function renderCollections() {
      if (!state.collections.length) {
        body.appendChild(el("div", { className: "oaw-meta", text: "No collections in this tenant yet. Ingest a document or click Sync Notes & Vault." }));
        return;
      }
      state.collections.forEach(function (c) {
        body.appendChild(el("div", { className: "oaw-nx-card" }, [
          el("div", { className: "oaw-nx-row" }, [
            el("div", { style: "display:flex;align-items:center;gap:8px" }, [
              el("strong", { text: c.name }),
              el("span", { className: "oaw-pill oaw-pill-ok", text: (c.doc_count || 0) + " docs" }),
            ]),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-sm",
              text: "Search collection →",
              onClick: function () { state.filterCol = c.name; state.tab = "search"; render(); },
            }),
          ]),
        ]));
      });
    }

    function renderApiMcp() {
      var mcpUrl = (state.cfg && state.cfg.mcp_url) || (window.location.origin + "/api/nexus/mcp");
      var keyPlaceholder = state.lastMintedToken || "awnx_<YOUR_KEY>";
      var nameIn = el("input", { className: "oaw-in", placeholder: "Key label (e.g. Claude Code Laptop)" });
      body.appendChild(el("div", { className: "oaw-nx-card" }, [
        el("strong", { text: "Mint Scoped AitherNexus API Key (awnx_*)" }),
        el("div", { className: "oaw-nx-row" }, [
          el("div", { style: "flex:1" }, [nameIn]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri oaw-btn-sm",
            text: "+ Mint Key",
            onClick: async function () {
              var r = await apiRaw("/api/nexus/keys", { method: "POST", body: JSON.stringify({ scope: scope, name: nameIn.value.trim() || "Nexus API Key" }) });
              if (!r.ok) { setNotice(errMsg(r, "Key mint failed"), true); return; }
              state.lastMintedToken = r.data.token || "";
              if (r.data.key) state.keys.unshift(r.data.key);
              copyText(state.lastMintedToken);
              setNotice("Minted scoped key (copied to clipboard — shown once below).", false);
            },
          }),
        ]),
        state.lastMintedToken ? el("div", { className: "oaw-note is-warn" }, [
          el("div", { style: "font-weight:700;margin-bottom:4px", text: "One-Time API Key (copy now — stored as SHA-256 hash only):" }),
          el("pre", { className: "oaw-code", text: state.lastMintedToken }),
        ]) : null,
      ]));

      if (state.keys.length) {
        body.appendChild(el("div", { className: "oaw-nx-card" }, [
          el("strong", { text: "Active Scoped Keys (" + state.keys.length + ")" }),
        ].concat(state.keys.map(function (k) {
          return el("div", { className: "oaw-vault-row" }, [
            el("div", null, [
              el("strong", { text: k.name }),
              " ",
              el("span", { className: "oaw-pill oaw-pill-muted", text: k.key_prefix + "…" }),
              el("div", { className: "oaw-meta", text: "Tenant: " + k.tenant_id + " · Created " + fmtTime(k.created_at) }),
            ]),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-danger oaw-btn-sm",
              text: "Revoke",
              onClick: async function () {
                var r = await apiRaw("/api/nexus/keys/" + encodeURIComponent(k.id), { method: "DELETE" });
                if (!r.ok) { setNotice(errMsg(r, "Revoke failed"), true); return; }
                state.keys = state.keys.filter(function (x) { return x.id !== k.id; });
                setNotice("Revoked key " + k.name + ".", false);
              },
            }),
          ]);
        }))));
      }

      var claudeCmd = "claude mcp add aithernexus --transport http " + mcpUrl + ' --header "Authorization: Bearer ' + keyPlaceholder + '"';
      var mcpJson = JSON.stringify({ mcpServers: { aithernexus: { url: mcpUrl, headers: { Authorization: "Bearer " + keyPlaceholder } } } }, null, 2);
      var curlCmd = "curl -sS -X POST " + window.location.origin + '/api/nexus/search -H "Authorization: Bearer ' + keyPlaceholder + '" -H "Content-Type: application/json" -d \'{"query":"deployment runbook"}\'';
      var embedUrl = (state.cfg && state.cfg.embeddings_url) || (window.location.origin + "/api/nexus/v1/embeddings");
      var embedCurl = "curl -sS -X POST " + embedUrl + ' -H "Authorization: Bearer ' + keyPlaceholder + '" -H "Content-Type: application/json" -d \'{"model":"aither-omni-embed","input":"sovereign distributed mesh routing"}\'';
      body.appendChild(el("div", { className: "oaw-nx-card" }, [
        el("div", { className: "oaw-nx-row" }, [
          el("strong", { text: "Connect Claude Code / Cursor / Agents via Streamable HTTP MCP" }),
          el("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, [
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy claude mcp add", onClick: function () { copyText(claudeCmd); setNotice("Copied claude mcp add command.", false); } }),
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy Embeddings curl", onClick: function () { copyText(embedCurl); setNotice("Copied /api/nexus/v1/embeddings curl command.", false); } }),
          ]),
        ]),
        el("pre", { className: "oaw-code", text: claudeCmd }),
        el("pre", { className: "oaw-code", text: mcpJson }),
        el("pre", { className: "oaw-code", text: curlCmd }),
        el("strong", { style: "font-size:12px;color:var(--muted);margin-top:4px", text: "OpenAI-Compatible Embeddings API (aither-omni-embed · 1024-dim)" }),
        el("pre", { className: "oaw-code", text: embedCurl }),
      ]));
    }

    function render() {
      renderBar();
      body.innerHTML = "";
      if (state.notice) {
        body.appendChild(el("div", { className: "oaw-note" + (state.noticeErr ? " is-err" : ""), text: state.notice }));
      }
      if (state.tab === "search") renderSearch();
      else if (state.tab === "ingest") renderIngest();
      else if (state.tab === "collections") renderCollections();
      else renderApiMcp();
    }

    render();
    loadAll();
    return { destroy: function () { alive = false; } };
  }

  // ── 8c. AitherSense Panel (OpenAWSensePanel — Affect, Pain, Circuits, API & MCP) ──
  function mountSense(host, opts) {
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var state = {
      tab: "affect",
      affect: { valence: 0.6, arousal: 0.3, focus: 0.8, stress: 0.1, mood_label: "Calm & Focused", preset: "calm", notes: "" },
      promptBlock: "",
      sensations: [],
      pains: [],
      circuits: [],
      keys: [],
      freshToken: "",
      mcpUrl: (window.location ? window.location.origin : "https://www.openaw.org") + "/api/sense/mcp",
      notice: "",
      isErr: false,
    };
    var root = el("div", { className: "oaw-nx" });
    var tabBar = el("div", { className: "oaw-nx-tabs" });
    var noticeEl = el("div", { className: "oaw-note", hidden: true });
    var body = el("div", { className: "oaw-nx-body" });
    root.appendChild(el("div", { className: "oaw-nx-head" }, [
      el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
        el("strong", { style: "color:var(--ink)", text: "◉ AitherSense" }),
        el("span", { className: "oaw-pill " + (scope === "personal" ? "oaw-pill-ok" : ""), text: scopeLabel(scope) }),
        el("span", { className: "oaw-pill oaw-pill-muted", text: "Tenant-Isolated Telemetry" }),
      ]),
      tabBar,
    ]));
    root.appendChild(noticeEl);
    root.appendChild(body);
    host.innerHTML = "";
    host.appendChild(root);

    function setNotice(txt, err) {
      state.notice = txt || "";
      state.isErr = Boolean(err);
      noticeEl.hidden = !state.notice;
      noticeEl.textContent = state.notice;
      noticeEl.className = "oaw-note" + (state.isErr ? " is-err" : "");
    }

    async function loadAll() {
      var [cr, pr, sr, br, kr] = await Promise.all([
        apiRaw("/api/sense/affect/prompt?" + scopeQs(scope)),
        apiRaw("/api/sense/pain?" + scopeQs(scope)),
        apiRaw("/api/sense/sensations?" + scopeQs(scope) + "&limit=25"),
        apiRaw("/api/sense/circuits?" + scopeQs(scope)),
        apiRaw("/api/sense/keys?" + scopeQs(scope)),
      ]);
      if (!alive) return;
      if (cr.ok && cr.data) {
        if (cr.data.affect) state.affect = cr.data.affect;
        state.promptBlock = cr.data.prompt || "";
      } else if (cr.status === 401) {
        setNotice("Sign in to use AitherSense.", true);
      }
      if (pr.ok && Array.isArray(pr.data.pains)) state.pains = pr.data.pains;
      if (sr.ok && Array.isArray(sr.data.sensations)) state.sensations = sr.data.sensations;
      if (br.ok && Array.isArray(br.data.circuits)) state.circuits = br.data.circuits;
      if (kr.ok && Array.isArray(kr.data.keys)) state.keys = kr.data.keys;
      render();
    }

    function renderAffect() {
      body.innerHTML = "";
      var presetRow = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px" });
      ["calm", "focused", "alert", "cautious", "creative"].forEach(function (pk) {
        presetRow.appendChild(el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm" + (state.affect.preset === pk ? " oaw-btn-pri" : ""),
          text: pk.charAt(0).toUpperCase() + pk.slice(1),
          onClick: async function () {
            var r = await apiRaw("/api/sense/affect", { method: "POST", body: JSON.stringify({ scope: scope, preset: pk }) });
            if (!r.ok) { setNotice(errMsg(r, "Affect update failed"), true); return; }
            setNotice("Affect preset set to " + pk + ".", false);
            loadAll();
          },
        }));
      });
      var notesIn = el("input", { className: "oaw-in", value: state.affect.notes || "", placeholder: "Operator steering note (optional)" });
      var saveBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "Save Note",
        onClick: async function () {
          var r = await apiRaw("/api/sense/affect", { method: "POST", body: JSON.stringify({ scope: scope, notes: notesIn.value.trim() }) });
          if (!r.ok) { setNotice(errMsg(r, "Save failed"), true); return; }
          setNotice("Saved Sense operator note.", false);
          loadAll();
        },
      });
      body.appendChild(el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Affect & Mood State", el("span", { className: "oaw-pill oaw-pill-ok", text: state.affect.mood_label || "Calm" })]),
        presetRow,
        el("div", { className: "oaw-meta", style: "margin-bottom:8px", text: "Valence " + state.affect.valence + " · Arousal " + state.affect.arousal + " · Focus " + state.affect.focus + " · Stress " + state.affect.stress }),
        el("div", { style: "display:flex;gap:8px" }, [notesIn, saveBtn]),
      ]));
      body.appendChild(el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Live Prompt Block (injected into AitherChat & AitherAeon when Sense is ON)"]),
        el("pre", { className: "oaw-code", text: state.promptBlock || "[No Sense state yet]" }),
      ]));
    }

    function renderPainSignals() {
      body.innerHTML = "";
      var compIn = el("input", { className: "oaw-in", placeholder: "Component (e.g. build-ci, api-edge)" });
      var sevSel = el("select", { className: "oaw-in" }, ["low", "medium", "high", "critical"].map(function (s) { return el("option", { value: s, text: s }); }));
      var msgIn = el("input", { className: "oaw-in", placeholder: "Pain message (e.g. timeout spike on /v1/chat)" });
      var emitBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "Report Pain",
        onClick: async function () {
          var r = await apiRaw("/api/sense/pain", { method: "POST", body: JSON.stringify({ scope: scope, component_id: compIn.value.trim() || "system", severity: sevSel.value, message: msgIn.value.trim() }) });
          if (!r.ok) { setNotice(errMsg(r, "Report pain failed"), true); return; }
          msgIn.value = "";
          setNotice("Reported pain signal.", false);
          loadAll();
        },
      });
      var painSec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Active Pain Signals (" + state.pains.length + ")"]),
        el("div", { className: "oaw-vault-form" }, [compIn, sevSel, msgIn, emitBtn]),
      ]);
      if (!state.pains.length) painSec.appendChild(el("div", { className: "oaw-meta", text: "Zero active pain signals." }));
      state.pains.forEach(function (p) {
        painSec.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "flex:1" }, [
            el("strong", { text: "[" + p.severity.toUpperCase() + "] " + p.component_id }),
            el("div", { className: "oaw-meta", text: p.message + " · " + fmtTime(p.created_at) }),
          ]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm",
            text: "Resolve",
            onClick: async function () {
              var r = await apiRaw("/api/sense/pain/" + encodeURIComponent(p.id) + "/resolve", { method: "POST", body: JSON.stringify({ scope: scope }) });
              if (r.ok) { setNotice("Resolved pain signal.", false); loadAll(); }
            },
          }),
        ]));
      });
      var snsIn = el("input", { className: "oaw-in", placeholder: "Record sensation/observation…" });
      var snsBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-sm",
        text: "+ Emit Sensation",
        onClick: async function () {
          var r = await apiRaw("/api/sense/sensations", { method: "POST", body: JSON.stringify({ scope: scope, summary: snsIn.value.trim() }) });
          if (!r.ok) { setNotice(errMsg(r, "Emit failed"), true); return; }
          snsIn.value = "";
          loadAll();
        },
      });
      var snsSec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Recent Sensations (" + state.sensations.length + ")"]),
        el("div", { style: "display:flex;gap:8px;margin-bottom:8px" }, [snsIn, snsBtn]),
      ]);
      state.sensations.slice(0, 15).forEach(function (s) {
        snsSec.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "flex:1" }, [
            el("strong", { text: s.kind + " (" + s.intensity + ")" }),
            el("div", { className: "oaw-meta", text: s.summary + " · " + fmtTime(s.created_at) }),
          ]),
        ]));
      });
      body.appendChild(painSec);
      body.appendChild(snsSec);
    }

    function renderCircuits() {
      body.innerHTML = "";
      var compIn = el("input", { className: "oaw-in", placeholder: "Component ID (e.g. payments-api)" });
      var errIn = el("input", { className: "oaw-in", placeholder: "Failure reason (optional)" });
      var failBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-danger oaw-btn-sm",
        text: "Record Failure",
        onClick: async function () {
          var cid = compIn.value.trim() || "default-service";
          var r = await apiRaw("/api/sense/circuit/" + encodeURIComponent(cid) + "/record_failure", { method: "POST", body: JSON.stringify({ scope: scope, error: errIn.value.trim() }) });
          if (!r.ok) { setNotice(errMsg(r, "Failed"), true); return; }
          setNotice("Recorded failure for " + cid + " (" + r.data.circuit.state + ").", false);
          loadAll();
        },
      });
      var okBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "Record Success",
        onClick: async function () {
          var cid = compIn.value.trim() || "default-service";
          var r = await apiRaw("/api/sense/circuit/" + encodeURIComponent(cid) + "/record_success", { method: "POST", body: JSON.stringify({ scope: scope }) });
          if (r.ok) { setNotice("Closed circuit for " + cid + ".", false); loadAll(); }
        },
      });
      var sec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Component Circuit Breakers (" + state.circuits.length + ")"]),
        el("div", { className: "oaw-vault-form" }, [compIn, errIn, failBtn, okBtn]),
      ]);
      if (!state.circuits.length) sec.appendChild(el("div", { className: "oaw-meta", text: "No tracked circuit breakers yet." }));
      state.circuits.forEach(function (c) {
        sec.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "flex:1" }, [
            el("strong", { text: c.component_id + " — " + c.state.toUpperCase() }),
            el("div", { className: "oaw-meta", text: "Failures " + c.failure_count + "/" + c.threshold + " · Successes " + c.success_count + (c.last_error ? " · " + c.last_error : "") }),
          ]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm",
            text: "Reset",
            onClick: async function () {
              var r = await apiRaw("/api/sense/circuit/" + encodeURIComponent(c.component_id) + "/reset", { method: "POST", body: JSON.stringify({ scope: scope }) });
              if (r.ok) loadAll();
            },
          }),
        ]));
      });
      body.appendChild(sec);
    }

    function renderApiMcp() {
      body.innerHTML = "";
      var keyIn = el("input", { className: "oaw-in", placeholder: "Key label (e.g. CI Runner / Agent)" });
      var mintBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "+ Mint awns_ Key",
        onClick: async function () {
          var r = await apiRaw("/api/sense/keys", { method: "POST", body: JSON.stringify({ scope: scope, name: keyIn.value.trim() || "Sense Key" }) });
          if (!r.ok) { setNotice(errMsg(r, "Key mint failed"), true); return; }
          state.freshToken = r.data.token || "";
          if (r.data.key) state.keys.unshift(r.data.key);
          render();
        },
      });
      var sec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Scoped AitherSense API Keys & Streamable HTTP MCP"]),
        el("div", { style: "display:flex;gap:8px;margin-bottom:8px" }, [keyIn, mintBtn]),
      ]);
      if (state.freshToken) {
        sec.appendChild(el("div", { className: "oaw-note", style: "margin-bottom:8px" }, [
          el("div", { style: "font-weight:700;margin-bottom:4px", text: "Copy awns_ token now (shown once):" }),
          el("div", { style: "display:flex;gap:6px" }, [
            el("code", { className: "oaw-code", style: "flex:1;margin:0", text: state.freshToken }),
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy", onClick: function () { copyText(state.freshToken); setNotice("Copied awns_ key.", false); } }),
          ]),
        ]));
      }
      var tok = state.freshToken || "awns_YOUR_SCOPED_KEY";
      sec.appendChild(el("pre", { className: "oaw-code", text: "claude mcp add aithersense --transport http " + state.mcpUrl + " --header \"Authorization: Bearer " + tok + "\"" }));
      state.keys.forEach(function (k) {
        sec.appendChild(el("div", { className: "oaw-vault-row", style: "margin-top:6px" }, [
          el("div", { style: "flex:1" }, [el("strong", { text: k.name + " (" + k.key_prefix + "…)" }), el("div", { className: "oaw-meta", text: fmtTime(k.created_at) })]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-danger oaw-btn-sm",
            text: "Revoke",
            onClick: async function () {
              var r = await apiRaw("/api/sense/keys/" + encodeURIComponent(k.id), { method: "DELETE" });
              if (r.ok) { state.keys = state.keys.filter(function (x) { return x.id !== k.id; }); render(); }
            },
          }),
        ]));
      });
      body.appendChild(sec);
    }

    function render() {
      tabBar.innerHTML = "";
      [
        { id: "affect", label: "Affect & Prompt" },
        { id: "pain", label: "Pain & Signals (" + state.pains.length + ")" },
        { id: "circuits", label: "Circuit Breakers (" + state.circuits.length + ")" },
        { id: "api", label: "API & MCP" },
      ].forEach(function (t) {
        tabBar.appendChild(el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm" + (state.tab === t.id ? " oaw-btn-pri" : ""),
          text: t.label,
          onClick: function () { state.tab = t.id; render(); },
        }));
      });
      if (state.tab === "affect") renderAffect();
      else if (state.tab === "pain") renderPainSignals();
      else if (state.tab === "circuits") renderCircuits();
      else renderApiMcp();
    }

    render();
    loadAll();
    return { destroy: function () { alive = false; } };
  }

  // ── 8d. AitherAeon Runtime Panel (OpenAWAeonPanel — Council, Personas, Routines, API & MCP) ──
  function mountAeon(host, opts) {
    ensureStyles();
    var o = opts || {};
    var scope = o.scope || "personal";
    var alive = true;
    var state = {
      tab: "sessions",
      personas: [],
      sessions: [],
      activeSessionId: "",
      turns: [],
      routines: [],
      keys: [],
      freshToken: "",
      stepping: false,
      mcpUrl: (window.location ? window.location.origin : "https://www.openaw.org") + "/api/aeon/mcp",
      notice: "",
      isErr: false,
    };
    var root = el("div", { className: "oaw-nx" });
    var tabBar = el("div", { className: "oaw-nx-tabs" });
    var noticeEl = el("div", { className: "oaw-note", hidden: true });
    var body = el("div", { className: "oaw-nx-body" });
    root.appendChild(el("div", { className: "oaw-nx-head" }, [
      el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
        el("strong", { style: "color:var(--ink)", text: "❖ AitherAeon Runtime" }),
        el("span", { className: "oaw-pill " + (scope === "personal" ? "oaw-pill-ok" : ""), text: scopeLabel(scope) }),
        el("span", { className: "oaw-pill oaw-pill-muted", text: "Custom Personas & Steerable Council" }),
      ]),
      tabBar,
    ]));
    root.appendChild(noticeEl);
    root.appendChild(body);
    host.innerHTML = "";
    host.appendChild(root);

    function setNotice(txt, err) {
      state.notice = txt || "";
      state.isErr = Boolean(err);
      noticeEl.hidden = !state.notice;
      noticeEl.textContent = state.notice;
      noticeEl.className = "oaw-note" + (state.isErr ? " is-err" : "");
    }

    async function loadSessionTurns(sid) {
      if (!sid) { state.turns = []; return; }
      var r = await apiRaw("/api/aeon/sessions/" + encodeURIComponent(sid) + "?" + scopeQs(scope));
      if (!alive || state.activeSessionId !== sid) return;
      if (r.ok && r.data) state.turns = Array.isArray(r.data.turns) ? r.data.turns : [];
      render();
    }

    async function loadAll() {
      var [pr, sr, rr, kr] = await Promise.all([
        apiRaw("/api/aeon/personas?" + scopeQs(scope)),
        apiRaw("/api/aeon/sessions?" + scopeQs(scope)),
        apiRaw("/api/aeon/routines?" + scopeQs(scope)),
        apiRaw("/api/aeon/keys?" + scopeQs(scope)),
      ]);
      if (!alive) return;
      if (pr.status === 401) setNotice("Sign in to use AitherAeon Runtime.", true);
      if (pr.ok && Array.isArray(pr.data.personas)) state.personas = pr.data.personas;
      if (sr.ok && Array.isArray(sr.data.sessions)) {
        state.sessions = sr.data.sessions;
        if (!state.activeSessionId && state.sessions.length) state.activeSessionId = state.sessions[0].id;
      }
      if (rr.ok && Array.isArray(rr.data.routines)) state.routines = rr.data.routines;
      if (kr.ok && Array.isArray(kr.data.keys)) state.keys = kr.data.keys;
      render();
      if (state.activeSessionId) loadSessionTurns(state.activeSessionId);
    }

    function renderSessions() {
      body.innerHTML = "";
      var titleIn = el("input", { className: "oaw-in", placeholder: "New council session title…" });
      var goalIn = el("input", { className: "oaw-in", placeholder: "Goal / problem statement…" });
      var createBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "+ Start Council",
        onClick: async function () {
          var pids = state.personas.slice(0, 3).map(function (p) { return p.id; });
          var r = await apiRaw("/api/aeon/sessions", { method: "POST", body: JSON.stringify({ scope: scope, title: titleIn.value.trim() || "Council Session", goal: goalIn.value.trim(), persona_ids: pids }) });
          if (!r.ok) { setNotice(errMsg(r, "Create session failed"), true); return; }
          state.sessions.unshift(r.data.session);
          state.activeSessionId = r.data.session.id;
          state.turns = [];
          titleIn.value = "";
          goalIn.value = "";
          render();
        },
      });
      body.appendChild(el("section", { className: "oaw-vault-sec" }, [
        el("div", { className: "oaw-vault-form" }, [titleIn, goalIn, createBtn]),
      ]));

      var activeSess = state.sessions.find(function (s) { return s.id === state.activeSessionId; }) || null;
      var sessPick = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px" });
      state.sessions.forEach(function (s) {
        sessPick.appendChild(el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm" + (s.id === state.activeSessionId ? " oaw-btn-pri" : ""),
          text: s.title + " (" + s.status + ")",
          onClick: function () { state.activeSessionId = s.id; loadSessionTurns(s.id); },
        }));
      });
      body.appendChild(sessPick);

      if (!activeSess) {
        body.appendChild(el("div", { className: "oaw-meta", text: "Create custom personas (Personas tab) and start a steerable council session above." }));
        return;
      }

      var steerIn = el("input", { className: "oaw-in", placeholder: "Live steering directive (redirects next council round)…" });
      var steerBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-sm",
        text: "Steer",
        onClick: async function () {
          var r = await apiRaw("/api/aeon/sessions/" + encodeURIComponent(activeSess.id) + "/steer", { method: "POST", body: JSON.stringify({ scope: scope, directive: steerIn.value.trim() }) });
          if (!r.ok) { setNotice(errMsg(r, "Steer failed"), true); return; }
          steerIn.value = "";
          setNotice("Injected live steering directive.", false);
          loadSessionTurns(activeSess.id);
        },
      });
      var promptIn = el("input", { className: "oaw-in", placeholder: "Prompt the council (optional)…" });
      var stepBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        disabled: state.stepping,
        text: state.stepping ? "Running Council…" : "▶ Run Council Turn",
        onClick: async function () {
          state.stepping = true;
          render();
          var r = await apiRaw("/api/aeon/sessions/" + encodeURIComponent(activeSess.id) + "/step", { method: "POST", body: JSON.stringify({ scope: scope, prompt: promptIn.value.trim() }) });
          state.stepping = false;
          if (!r.ok) { setNotice(errMsg(r, "Council turn failed"), true); render(); return; }
          promptIn.value = "";
          loadSessionTurns(activeSess.id);
        },
      });
      var sec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, [activeSess.title, el("span", { className: "oaw-pill oaw-pill-muted", text: activeSess.status })]),
        activeSess.goal ? el("div", { className: "oaw-meta", style: "margin-bottom:8px", text: "Goal: " + activeSess.goal }) : null,
        el("div", { style: "display:flex;gap:6px;margin-bottom:6px" }, [steerIn, steerBtn]),
        el("div", { style: "display:flex;gap:6px;margin-bottom:10px" }, [promptIn, stepBtn]),
      ]);
      if (!state.turns.length) sec.appendChild(el("div", { className: "oaw-meta", text: "No turns yet — click Run Council Turn." }));
      state.turns.forEach(function (t) {
        sec.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "flex:1" }, [
            el("strong", { text: (t.speaker_type === "steer" ? "⚡ " : t.speaker_type === "persona" ? "❖ " : "▸ ") + (t.speaker_name || t.speaker_type) }),
            el("div", { style: "white-space:pre-wrap;margin-top:4px;color:var(--ink)", text: t.content }),
            t.model ? el("div", { className: "oaw-meta", style: "margin-top:3px", text: t.model + (t.citations && t.citations.length ? " · " + t.citations.length + " citation(s)" : "") }) : null,
          ]),
        ]));
      });
      body.appendChild(sec);
    }

    function renderPersonas() {
      body.innerHTML = "";
      var tmplRow = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px" }, [
        el("span", { className: "oaw-meta", style: "align-self:center", text: "Quick-add starter:" }),
      ].concat(["architect", "reviewer", "researcher"].map(function (tk) {
        return el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm",
          text: "+ " + tk.charAt(0).toUpperCase() + tk.slice(1),
          onClick: async function () {
            var r = await apiRaw("/api/aeon/personas", { method: "POST", body: JSON.stringify({ scope: scope, template: tk, use_nexus_rag: true, use_sense: true }) });
            if (r.ok) { setNotice("Added " + r.data.persona.name + ".", false); loadAll(); }
          },
        });
      })));
      var nameIn = el("input", { className: "oaw-in", placeholder: "Persona name" });
      var roleIn = el("input", { className: "oaw-in", placeholder: "Role (e.g. Security Lead)" });
      var sysIn = el("textarea", { className: "oaw-in", placeholder: "System prompt instructions…", style: "min-height:60px" });
      var addBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "+ Create Persona",
        onClick: async function () {
          var r = await apiRaw("/api/aeon/personas", { method: "POST", body: JSON.stringify({ scope: scope, name: nameIn.value.trim(), role: roleIn.value.trim(), system_prompt: sysIn.value.trim(), use_nexus_rag: true, use_sense: true }) });
          if (!r.ok) { setNotice(errMsg(r, "Create persona failed"), true); return; }
          nameIn.value = ""; roleIn.value = ""; sysIn.value = "";
          loadAll();
        },
      });
      var sec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Your Custom Tenant Personas (" + state.personas.length + ")"]),
        tmplRow,
        el("div", { style: "display:grid;gap:6px;margin-bottom:8px" }, [
          el("div", { style: "display:flex;gap:6px" }, [nameIn, roleIn, addBtn]),
          sysIn,
        ]),
      ]);
      state.personas.forEach(function (p) {
        sec.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "flex:1" }, [
            el("strong", { text: p.name + (p.role ? " · " + p.role : "") }),
            el("div", { className: "oaw-meta", text: p.model + (p.use_nexus_rag ? " · RAG" : "") + (p.use_sense ? " · Sense" : "") }),
          ]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-danger oaw-btn-sm",
            text: "Delete",
            onClick: async function () {
              var r = await apiRaw("/api/aeon/personas/" + encodeURIComponent(p.id) + "?" + scopeQs(scope), { method: "DELETE" });
              if (r.ok) loadAll();
            },
          }),
        ]));
      });
      body.appendChild(sec);
    }

    function renderRoutines() {
      body.innerHTML = "";
      var nameIn = el("input", { className: "oaw-in", placeholder: "Routine name (e.g. Daily Risk Sweep)" });
      var promptIn = el("input", { className: "oaw-in", placeholder: "Routine prompt…" });
      var addBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "+ Add Routine",
        onClick: async function () {
          var r = await apiRaw("/api/aeon/routines", { method: "POST", body: JSON.stringify({ scope: scope, name: nameIn.value.trim(), prompt: promptIn.value.trim(), persona_id: state.personas[0] ? state.personas[0].id : "" }) });
          if (!r.ok) { setNotice(errMsg(r, "Add routine failed"), true); return; }
          nameIn.value = ""; promptIn.value = "";
          loadAll();
        },
      });
      var sec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Autonomous Routines / Wills (" + state.routines.length + ")"]),
        el("div", { className: "oaw-vault-form" }, [nameIn, promptIn, addBtn]),
      ]);
      state.routines.forEach(function (rt) {
        sec.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "flex:1" }, [
            el("strong", { text: rt.name + (rt.enabled ? " (ON)" : " (OFF)") }),
            el("div", { className: "oaw-meta", text: rt.prompt }),
            rt.last_output ? el("pre", { className: "oaw-code", style: "margin-top:4px", text: rt.last_output }) : null,
          ]),
          el("div", { style: "display:flex;gap:6px" }, [
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-pri oaw-btn-sm",
              text: "Run Now",
              onClick: async function () {
                setNotice("Running routine " + rt.name + "…", false);
                var r = await apiRaw("/api/aeon/routines/" + encodeURIComponent(rt.id) + "/run", { method: "POST", body: JSON.stringify({ scope: scope }) });
                if (!r.ok) { setNotice(errMsg(r, "Routine run failed"), true); return; }
                setNotice("Routine completed on " + (r.data.model || "sovereign GPU") + ".", false);
                loadAll();
              },
            }),
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-danger oaw-btn-sm",
              text: "Delete",
              onClick: async function () {
                var r = await apiRaw("/api/aeon/routines/" + encodeURIComponent(rt.id) + "?" + scopeQs(scope), { method: "DELETE" });
                if (r.ok) loadAll();
              },
            }),
          ]),
        ]));
      });
      body.appendChild(sec);
    }

    function renderApiMcp() {
      body.innerHTML = "";
      var keyIn = el("input", { className: "oaw-in", placeholder: "Key label (e.g. Orchestrator / CLI)" });
      var mintBtn = el("button", {
        type: "button",
        className: "oaw-btn oaw-btn-pri oaw-btn-sm",
        text: "+ Mint awae_ Key",
        onClick: async function () {
          var r = await apiRaw("/api/aeon/keys", { method: "POST", body: JSON.stringify({ scope: scope, name: keyIn.value.trim() || "Aeon Key" }) });
          if (!r.ok) { setNotice(errMsg(r, "Key mint failed"), true); return; }
          state.freshToken = r.data.token || "";
          if (r.data.key) state.keys.unshift(r.data.key);
          render();
        },
      });
      var sec = el("section", { className: "oaw-vault-sec" }, [
        el("h4", null, ["Scoped AitherAeon API Keys & Streamable HTTP MCP"]),
        el("div", { style: "display:flex;gap:8px;margin-bottom:8px" }, [keyIn, mintBtn]),
      ]);
      if (state.freshToken) {
        sec.appendChild(el("div", { className: "oaw-note", style: "margin-bottom:8px" }, [
          el("div", { style: "font-weight:700;margin-bottom:4px", text: "Copy awae_ token now (shown once):" }),
          el("div", { style: "display:flex;gap:6px" }, [
            el("code", { className: "oaw-code", style: "flex:1;margin:0", text: state.freshToken }),
            el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy", onClick: function () { copyText(state.freshToken); setNotice("Copied awae_ key.", false); } }),
          ]),
        ]));
      }
      var tok = state.freshToken || "awae_YOUR_SCOPED_KEY";
      sec.appendChild(el("pre", { className: "oaw-code", text: "claude mcp add aitheraeon --transport http " + state.mcpUrl + " --header \"Authorization: Bearer " + tok + "\"" }));
      state.keys.forEach(function (k) {
        sec.appendChild(el("div", { className: "oaw-vault-row", style: "margin-top:6px" }, [
          el("div", { style: "flex:1" }, [el("strong", { text: k.name + " (" + k.key_prefix + "…)" }), el("div", { className: "oaw-meta", text: fmtTime(k.created_at) })]),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-danger oaw-btn-sm",
            text: "Revoke",
            onClick: async function () {
              var r = await apiRaw("/api/aeon/keys/" + encodeURIComponent(k.id), { method: "DELETE" });
              if (r.ok) { state.keys = state.keys.filter(function (x) { return x.id !== k.id; }); render(); }
            },
          }),
        ]));
      });
      body.appendChild(sec);
    }

    function render() {
      tabBar.innerHTML = "";
      [
        { id: "sessions", label: "Council (" + state.sessions.length + ")" },
        { id: "personas", label: "Personas (" + state.personas.length + ")" },
        { id: "routines", label: "Routines (" + state.routines.length + ")" },
        { id: "api", label: "API & MCP" },
      ].forEach(function (t) {
        tabBar.appendChild(el("button", {
          type: "button",
          className: "oaw-btn oaw-btn-sm" + (state.tab === t.id ? " oaw-btn-pri" : ""),
          text: t.label,
          onClick: function () { state.tab = t.id; render(); },
        }));
      });
      if (state.tab === "sessions") renderSessions();
      else if (state.tab === "personas") renderPersonas();
      else if (state.tab === "routines") renderRoutines();
      else renderApiMcp();
    }

    render();
    loadAll();
    return { destroy: function () { alive = false; } };
  }

  // ── 9. Company Space quick windows (Tasks / Docs lists) ─────────────────────
  function mountSpaceList(host, opts) {
    var o = opts || {};
    var wrap = el("div", { style: "padding:12px;display:grid;gap:8px" }, [el("div", { className: "oaw-meta", text: "Loading " + o.label + "…" })]);
    host.innerHTML = "";
    host.appendChild(wrap);
    apiRaw(o.path).then(function (r) {
      wrap.innerHTML = "";
      var head = el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px" }, [
        el("strong", { style: "color:var(--ink)", text: o.label + " · s/" + o.slug }),
        o.onOpenFull ? el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Open full " + o.label + " →", onClick: o.onOpenFull }) : null,
      ]);
      wrap.appendChild(head);
      if (!r.ok) { wrap.appendChild(el("div", { className: "oaw-note is-warn", text: errMsg(r, "Unable to load " + o.label) })); return; }
      var items = o.pick(r.data) || [];
      if (!items.length) { wrap.appendChild(el("div", { className: "oaw-meta", text: "Nothing here yet." })); return; }
      items.slice(0, 40).forEach(function (it) {
        wrap.appendChild(el("div", { className: "oaw-vault-row" }, [
          el("div", { style: "min-width:0;flex:1" }, [
            el("div", { style: "font-weight:650;color:var(--ink)", text: it.title }),
            it.meta ? el("div", { className: "oaw-meta", text: it.meta }) : null,
          ]),
          it.badge ? el("span", { className: "oaw-pill oaw-pill-muted", text: it.badge }) : null,
        ]));
      });
    });
    return { destroy: function () {} };
  }

  // ── 10. Workstation Window Manager ──────────────────────────────────────────
  var WS_WINDOW_DEFS = {
    aitheros: { title: "AitherOS", icon: "◈", frame: true },
    awnix: { title: "awnix", icon: ">_", frame: true },
    browser: { title: "AitherBrowser", icon: "◎" },
    nexus: { title: "AitherNexus", icon: "◈" },
    sense: { title: "AitherSense", icon: "◉" },
    aeon: { title: "AitherAeon Runtime", icon: "❖" },
    beam: { title: "awbeam Remote Desktop", icon: "▣" },
    term: { title: "awsh Terminal", icon: "$_" },
    notes: { title: "Private Notes", icon: "✎" },
    ai: { title: "AitherChat", icon: "✦" },
    vault: { title: "Vault & Mesh Control", icon: "⬡" },
    one: { title: "AitherOne", icon: "◧", frame: true },
    mail: { title: "AitherMail", icon: "✉" },
    studio: { title: "AitherStudio", icon: "✦", frame: true },
    strata: { title: "AitherStrata", icon: "▤" },
    agents: { title: "Agents & MCP", icon: "◎" },
    swarms: { title: "Swarms & Compute", icon: "⚡" },
    store: { title: "Apps & Store", icon: "⊞" },
    room: { title: "Company Room", icon: "▷", company: true },
    repos: { title: "Repos & PRs", icon: "⌘", company: true },
    tunnels: { title: "Tunnels & Previews", icon: "⇄", company: true },
    tasks: { title: "Tasks", icon: "☑", company: true },
    docs: { title: "Docs", icon: "≡", company: true },
    salescompel: { title: "SalesCompel", icon: "💼", frame: true, hydra: true },
    signxline: { title: "SignXLine", icon: "✍", frame: true, hydra: true },
    greetwell: { title: "Greetwell", icon: "💬", frame: true, hydra: true },
    gidora: { title: "Gidora", icon: "⬡", frame: true, hydra: true },
    sophidora: { title: "Sophidora", icon: "▤", frame: true, hydra: true },
    servidora: { title: "Servidora", icon: "⚙", frame: true, hydra: true },
    datawell: { title: "DataWell", icon: "📊", frame: true, hydra: true },
    serenehr: { title: "SereneHR", icon: "◎", frame: true, hydra: true },
    whisperwell: { title: "Whisperwell", icon: "◈", frame: true, hydra: true },
    zeroauthy: { title: "ZeroAuthy", icon: "🛡", frame: true, hydra: true },
  };
  var WS_HYDRA_KINDS = ["salescompel", "signxline", "greetwell", "gidora", "sophidora", "servidora", "datawell", "serenehr", "whisperwell", "zeroauthy"];
  var WS_PERSONAL_KINDS = ["aitheros", "awnix", "browser", "nexus", "ai", "notes", "one", "mail", "studio", "strata", "agents", "swarms", "store", "beam", "term", "sense", "aeon", "vault"];
  var WS_COMPANY_KINDS = ["room", "tasks", "docs", "repos", "tunnels"].concat(WS_HYDRA_KINDS);

  function workstationKinds(mode) {
    return mode === "company" ? WS_PERSONAL_KINDS.concat(WS_COMPANY_KINDS) : WS_PERSONAL_KINDS.slice();
  }

  function mountWorkstation(container, opts) {
    ensureStyles();
    var o = opts || {};
    var mode = o.mode === "company" ? "company" : "personal";
    var slug = o.slug || "";
    var scope = mode === "personal" ? "personal" : "space:" + slug;
    var storeKey = "oaw-os-wm-v1:" + (mode === "personal" ? "personal" : "space:" + slug);
    var allowed = workstationKinds(mode);
    var alive = true;
    var wins = {};
    var wm = loadLayout();

    function loadLayout() {
      var defLay = o.defaultLayout || "1up";
      var def = mode === "personal"
        ? { open: ["aitheros", "awnix", "browser"], minimized: {}, maximized: "", layout: defLay, focus: "aitheros", v: 4 }
        : { open: ["aitheros", "awnix", "room", "tasks"], minimized: {}, maximized: "", layout: defLay, focus: "aitheros", v: 4 };
      try {
        var raw = window.localStorage && window.localStorage.getItem(storeKey);
        if (!raw) return def;
        var parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.open) || parsed.v !== 4) return def;
        parsed.open = parsed.open.filter(function (k) { return allowed.indexOf(k) >= 0; });
        if (!parsed.open.length) parsed.open = def.open.slice();
        parsed.minimized = parsed.minimized && typeof parsed.minimized === "object" ? parsed.minimized : {};
        if (["1up", "split", "grid"].indexOf(parsed.layout) < 0) parsed.layout = defLay;
        if (parsed.open.indexOf(parsed.focus) < 0) parsed.focus = parsed.open[parsed.open.length - 1] || "";
        if (parsed.open.indexOf(parsed.maximized) < 0) parsed.maximized = "";
        return parsed;
      } catch (_) {
        return def;
      }
    }

    function saveLayout() {
      try {
        if (window.localStorage) window.localStorage.setItem(storeKey, JSON.stringify({ open: wm.open, minimized: wm.minimized, maximized: wm.maximized, layout: wm.layout, focus: wm.focus, v: 4 }));
      } catch (_) {}
      if (typeof o.onLayoutChange === "function") o.onLayoutChange(wm.layout);
    }

    var root = el("div", { className: "oaw-wm", "data-wm-mode": mode });
    var area = el("div", { className: "oaw-wm-area c1" });
    var dock = el("div", { className: "oaw-wm-dock", "aria-label": "Window dock" });
    root.appendChild(area);
    root.appendChild(dock);
    container.innerHTML = "";
    container.appendChild(root);

    function openSpaceTab(ch) {
      if (typeof o.onOpenSpaceTab === "function") o.onOpenSpaceTab(ch);
    }

    function mountContent(kind, body, extra) {
      var ex = extra || {};
      if (kind === "aitheros" || (WS_WINDOW_DEFS[kind] && WS_WINDOW_DEFS[kind].hydra)) {
        body.classList.add("is-frame");
        var qs = new URLSearchParams();
        var docEl2 = typeof document !== "undefined" ? document.documentElement : null;
        var isHydra = Boolean(WS_WINDOW_DEFS[kind] && WS_WINDOW_DEFS[kind].hydra);
        var tier2 = isHydra ? "uprizeos" : (mode === "personal" ? "homeos" : "aitheros");
        var theme2 = themeForUprizeTier(tier2, docEl2);
        var accent2 = (docEl2 && docEl2.getAttribute("data-accent")) || "aither";
        qs.set("embed", "1");
        qs.set("mode", isHydra ? "hydra" : (mode === "personal" ? "personal" : "company"));
        qs.set("tier", tier2);
        if (slug) {
          qs.set("project", slug);
          qs.set("workspace", slug);
          qs.set("slug", slug);
        }
        if (isHydra) qs.set("app", kind);
        qs.set("theme", theme2);
        qs.set("accent", theme2 === "hearth" ? "hearth" : (accent2 === "hearth" ? "aither" : accent2));
        var osUrl = "https://uprize.aitherium.com/?" + qs.toString();
        var ofr = el("iframe", {
          className: "oaw-os-frame",
          style: "flex:1;width:100%;height:100%;min-height:0;border:0;background:var(--paper,var(--bg))",
          title: isHydra ? ("UprizeOS · " + WS_WINDOW_DEFS[kind].title) : "AitherOS Living Desktop",
          src: osUrl,
          credentialless: "",
          allow: "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen",
          referrerpolicy: "strict-origin-when-cross-origin",
        });
        body.appendChild(ofr);
        return { destroy: function () { try { ofr.src = "about:blank"; } catch (_) {} } };
      }
      if (kind === "awnix") {
        body.classList.add("is-frame");
        var linuxUrl = "/linux?workspace=" + encodeURIComponent(slug || "openaw") + "&embed=desktop";
        var lfr = el("iframe", {
          className: "oaw-os-frame oaw-awnix-frame",
          style: "flex:1;width:100%;height:100%;min-height:0;border:0;background:var(--paper,var(--bg))",
          title: "awnix Linux 7 + awzeal",
          src: linuxUrl,
          allow: "cross-origin-isolated; clipboard-read; clipboard-write; fullscreen",
          referrerpolicy: "strict-origin-when-cross-origin",
        });
        body.appendChild(lfr);
        return { destroy: function () { try { lfr.src = "about:blank"; } catch (_) {} } };
      }
      if (kind === "one") {
        body.classList.add("is-frame");
        body.appendChild(el("iframe", {
          className: "oaw-os-frame",
          style: "flex:1;width:100%;height:100%;min-height:0;border:0",
          title: "AitherOne — Docs, Sheets, Slides & Blog CMS",
          src: "/one?workspace=" + encodeURIComponent(slug || "openaw") + "&embed=1",
          allow: "clipboard-read; clipboard-write; fullscreen",
        }));
        return null;
      }
      if (kind === "mail") {
        if (window.OpenAWWorkspaceMail && typeof window.OpenAWWorkspaceMail.mount === "function") {
          window.OpenAWWorkspaceMail.mount(body, { slug: slug || "openaw", projectName: o.projectName || slug, signedIn: Boolean(o.signedIn), isLead: Boolean(o.isLead), onSignIn: o.onSignIn, onToast: o.onToast });
        } else body.appendChild(el("div", { className: "oaw-note", text: "AitherMail is loading…" }));
        return null;
      }
      if (kind === "studio") {
        body.classList.add("is-frame");
        body.appendChild(el("iframe", {
          className: "oaw-os-frame",
          style: "flex:1;width:100%;height:100%;min-height:0;border:0",
          title: "AitherStudio",
          src: "https://studio.aitherium.com/studio?mode=media&workspace=" + encodeURIComponent(slug || "openaw") + "&embed=1",
          credentialless: "",
          allow: "clipboard-read; clipboard-write; microphone; camera; display-capture; fullscreen",
          referrerpolicy: "strict-origin-when-cross-origin",
        }));
        return null;
      }
      if (kind === "strata") {
        if (typeof o.mountStrataApp === "function") {
          o.mountStrataApp(body, "strata");
        } else body.appendChild(el("div", { className: "oaw-note", text: "AitherStrata Vault is loading…" }));
        return null;
      }
      if (kind === "agents") {
        if (window.OpenAWWorkspaceHub && typeof window.OpenAWWorkspaceHub.mountAgentsMcp === "function") {
          window.OpenAWWorkspaceHub.mountAgentsMcp(body, { slug: slug || "openaw", projectName: o.projectName || slug, signedIn: Boolean(o.signedIn), isLead: Boolean(o.isLead), initialSubtab: "agents", onSignIn: o.onSignIn, onOpenApps: function () { openWindow("store"); } });
        } else body.appendChild(el("div", { className: "oaw-note", text: "Agents & MCP is loading…" }));
        return null;
      }
      if (kind === "swarms") {
        if (window.OpenAWWorkspaceSwarms && typeof window.OpenAWWorkspaceSwarms.mountSwarmsCompute === "function") {
          window.OpenAWWorkspaceSwarms.mountSwarmsCompute(body, { slug: slug || "openaw", projectName: o.projectName || slug, signedIn: Boolean(o.signedIn), isLead: Boolean(o.isLead), initialSubtab: "swarms", onOpenApps: function () { openWindow("store"); } });
        } else body.appendChild(el("div", { className: "oaw-note", text: "Swarms & Compute is loading…" }));
        return null;
      }
      if (kind === "store") {
        if (typeof o.mountAppsStore === "function") {
          o.mountAppsStore(body, slug || "openaw");
        } else body.appendChild(el("div", { className: "oaw-note", text: "Workspace Apps & Store is loading…" }));
        return null;
      }
      if (kind === "browser") return mountBrowser(body, { scope: scope, onToast: o.onToast });
      if (kind === "nexus") return mountNexus(body, { scope: scope, initialCollection: ex.collection || "", onToast: o.onToast });
      if (kind === "sense") return mountSense(body, { scope: scope, onToast: o.onToast });
      if (kind === "aeon") return mountAeon(body, { scope: scope, onToast: o.onToast });
      if (kind === "beam") {
        return mountBeamWindow(body, {
          device: ex.device,
          onOpenMesh: function () { openSpaceTab("__mesh__"); },
          onOpenShell: function (dev) { openWindow("term", { device: dev }); },
        });
      }
      if (kind === "term") {
        return mountTermWindow(body, {
          device: ex.device,
          onOpenMesh: function () { openSpaceTab("__mesh__"); },
          onOpenDesktop: function (dev) { openWindow("beam", { device: dev }); },
        });
      }
      if (kind === "notes") return mountNotes(body, { scope: scope, onToast: o.onToast });
      if (kind === "ai") return mountAiChat(body, { scope: scope, onOpenNexus: function (col) { openWindow("nexus", { collection: col || "" }); } });
      if (kind === "vault") {
        return mountVault(body, {
          scope: scope,
          onOpenDevice: function (dev, which) { openWindow(which === "term" ? "term" : "beam", { device: dev }); },
        });
      }
      if (kind === "room") {
        if (window.OpenAWWorkspaceSwarms && typeof window.OpenAWWorkspaceSwarms.mountSwarmsCompute === "function") {
          window.OpenAWWorkspaceSwarms.mountSwarmsCompute(body, { slug: slug, projectName: o.projectName || slug, signedIn: Boolean(o.signedIn), isLead: Boolean(o.isLead), initialSubtab: "rooms", focusedRoom: true });
        } else body.appendChild(el("div", { className: "oaw-note", text: "Company Room is loading…" }));
        return null;
      }
      if (kind === "repos" || kind === "tunnels") {
        if (window.OpenAWDevPanel && typeof window.OpenAWDevPanel.mount === "function") {
          window.OpenAWDevPanel.mount(body, slug, { initialTab: kind === "repos" ? "repos" : "tunnels" });
        } else body.appendChild(el("div", { className: "oaw-note", text: "Dev Console is loading…" }));
        return null;
      }
      if (kind === "tasks") {
        return mountSpaceList(body, {
          label: "Tasks",
          slug: slug,
          path: "/api/projects/" + encodeURIComponent(slug) + "/tasks",
          onOpenFull: function () { openSpaceTab("__tasks__"); },
          pick: function (d) {
            return (d.tasks || []).map(function (t) {
              return { title: t.title || t.name || "Untitled task", meta: [t.assignee_login ? "@" + t.assignee_login : "", t.due_at ? "due " + fmtTime(t.due_at) : ""].filter(Boolean).join(" · "), badge: t.status || t.state || "" };
            });
          },
        });
      }
      if (kind === "docs") {
        return mountSpaceList(body, {
          label: "Docs",
          slug: slug,
          path: "/api/projects/" + encodeURIComponent(slug) + "/docs",
          onOpenFull: function () { openSpaceTab("__docs__"); },
          pick: function (d) {
            return (d.docs || []).map(function (x) {
              return { title: x.title || x.slug || "Untitled doc", meta: (x.updated_at ? "updated " + fmtTime(x.updated_at) : "") + (x.author_login ? " · @" + x.author_login : ""), badge: x.status || "" };
            });
          },
        });
      }
      return null;
    }

    function buildWindow(kind, extra) {
      var def = WS_WINDOW_DEFS[kind];
      var body = el("div", { className: "oaw-win-body" });
      var maxBtn = el("button", { type: "button", title: "Maximize", "aria-label": "Maximize " + def.title, text: "▢" });
      var winEl = el("section", { className: "oaw-win", "data-win": kind, "aria-label": def.title }, [
        el("header", { className: "oaw-win-bar" }, [
          el("div", { className: "oaw-win-title" }, [
            el("span", { className: "oaw-os-appic", text: def.icon }),
            el("span", { text: def.title }),
            el("span", { className: "oaw-pill " + (def.company ? "" : (mode === "personal" ? "oaw-pill-ok" : "oaw-pill-muted")), text: def.company ? "s/" + slug : scopeLabel(scope) }),
          ]),
          el("div", { className: "oaw-win-ctl" }, [
            el("button", { type: "button", title: "Minimize", "aria-label": "Minimize " + def.title, text: "▁", onClick: function (ev) { ev.stopPropagation(); minimize(kind); } }),
            maxBtn,
            el("button", { type: "button", className: "is-close", title: "Close", "aria-label": "Close " + def.title, text: "×", onClick: function (ev) { ev.stopPropagation(); closeWindow(kind); } }),
          ]),
        ]),
        body,
      ]);
      maxBtn.addEventListener("click", function (ev) { ev.stopPropagation(); toggleMax(kind); });
      winEl.addEventListener("mousedown", function () { if (wm.focus !== kind) { wm.focus = kind; saveLayout(); applyLayout(); } }, true);
      winEl.querySelector(".oaw-win-bar").addEventListener("dblclick", function () { toggleMax(kind); });
      area.appendChild(winEl);
      var rec = { kind: kind, el: winEl, body: body, maxBtn: maxBtn, handle: null };
      wins[kind] = rec;
      rec.handle = mountContent(kind, body, extra);
      return rec;
    }

    function visibleKinds() {
      var vis = wm.open.filter(function (k) { return !wm.minimized[k]; });
      if (wm.maximized && vis.indexOf(wm.maximized) >= 0) return [wm.maximized];
      if (!vis.length) return [];
      var focus = vis.indexOf(wm.focus) >= 0 ? wm.focus : vis[vis.length - 1];
      if (wm.layout === "1up") return [focus];
      if (wm.layout === "split") {
        var others = vis.filter(function (k) { return k !== focus; });
        return others.length ? [others[others.length - 1], focus] : [focus];
      }
      return vis.slice(0, 6);
    }

    function applyLayout() {
      if (!alive) return;
      var shown = visibleKinds();
      var cols = shown.length <= 1 ? 1 : shown.length <= 4 ? 2 : 3;
      area.className = "oaw-wm-area c" + cols;
      var emptyEl = area.querySelector(".oaw-wm-empty");
      if (emptyEl) emptyEl.remove();
      Object.keys(wins).forEach(function (k) {
        var rec = wins[k];
        var idx = shown.indexOf(k);
        rec.el.hidden = idx < 0;
        rec.el.style.order = String(idx < 0 ? 99 : idx);
        rec.el.classList.toggle("is-focus", k === wm.focus && idx >= 0);
        rec.maxBtn.textContent = wm.maximized === k ? "❐" : "▢";
        rec.maxBtn.title = wm.maximized === k ? "Restore" : "Maximize";
      });
      if (!shown.length) {
        var primaryKeys = (mode === "personal" ? ["browser", "ai", "term", "notes"] : ["browser", "room", "tasks", "docs"]).filter(function (k) { return allowed.indexOf(k) >= 0; });
        if (!primaryKeys.length) primaryKeys = allowed.slice(0, 4);
        area.appendChild(el("div", { className: "oaw-wm-empty", style: "padding:24px" }, [
          el("div", { style: "font-size:14px;font-weight:650;color:var(--ink)", text: wm.open.length ? "All windows are minimized" : "Ready when you are" }),
          el("div", { style: "font-size:12px;color:var(--muted);margin-bottom:6px", text: "Pick a window to launch, or use + Window… in the bar above." }),
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:460px" }, primaryKeys.map(function (k) {
            return el("button", { type: "button", className: "oaw-btn", text: WS_WINDOW_DEFS[k].icon + "  " + WS_WINDOW_DEFS[k].title, onClick: function () { openWindow(k); } });
          })),
        ]));
      }
      renderDock();
    }

    function renderDock() {
      dock.innerHTML = "";
      if (!o.embedded) {
        dock.appendChild(el("span", { className: "oaw-wm-dock-lbl", text: mode === "personal" ? "Personal · Private" : "Company · s/" + slug }));
      }
      wm.open.forEach(function (k) {
        var def = WS_WINDOW_DEFS[k];
        dock.appendChild(el("button", {
          type: "button",
          className: "oaw-wm-dockbtn" + (wm.minimized[k] ? " is-min" : "") + (wm.focus === k && !wm.minimized[k] ? " is-on" : ""),
          title: wm.minimized[k] ? "Restore " + def.title : "Focus / minimize " + def.title,
          onClick: function () {
            if (wm.minimized[k]) { delete wm.minimized[k]; wm.focus = k; }
            else if (wm.focus === k && visibleKinds().indexOf(k) >= 0) { minimize(k); return; }
            else wm.focus = k;
            if (wm.maximized && wm.maximized !== k) wm.maximized = "";
            saveLayout();
            applyLayout();
          },
        }, [el("span", { text: def.icon }), el("span", { text: def.title })]));
      });
    }

    function openWindow(kind, extra) {
      if (!alive || allowed.indexOf(kind) < 0) return;
      var rec = wins[kind];
      if (!rec) rec = buildWindow(kind, extra);
      else if (extra && extra.device && rec.handle && typeof rec.handle.open === "function") rec.handle.open(extra.device);
      if (wm.open.indexOf(kind) < 0) wm.open.push(kind);
      delete wm.minimized[kind];
      if (wm.maximized && wm.maximized !== kind) wm.maximized = "";
      wm.focus = kind;
      saveLayout();
      applyLayout();
    }

    function minimize(kind) {
      wm.minimized[kind] = true;
      if (wm.maximized === kind) wm.maximized = "";
      var vis = wm.open.filter(function (k) { return !wm.minimized[k]; });
      if (wm.focus === kind) wm.focus = vis[vis.length - 1] || kind;
      saveLayout();
      applyLayout();
    }

    function toggleMax(kind) {
      wm.maximized = wm.maximized === kind ? "" : kind;
      wm.focus = kind;
      delete wm.minimized[kind];
      saveLayout();
      applyLayout();
    }

    function closeWindow(kind) {
      var rec = wins[kind];
      if (rec) {
        if (rec.handle && typeof rec.handle.destroy === "function") rec.handle.destroy();
        rec.el.remove();
        delete wins[kind];
      }
      wm.open = wm.open.filter(function (k) { return k !== kind; });
      delete wm.minimized[kind];
      if (wm.maximized === kind) wm.maximized = "";
      if (wm.focus === kind) wm.focus = wm.open[wm.open.length - 1] || "";
      saveLayout();
      applyLayout();
    }

    function setLayout(layout) {
      if (["1up", "split", "grid"].indexOf(layout) < 0) return;
      wm.layout = layout;
      wm.maximized = "";
      saveLayout();
      applyLayout();
    }

    wm.open.forEach(function (k) { buildWindow(k); });
    applyLayout();

    return {
      mode: mode,
      scope: scope,
      openWindow: openWindow,
      setLayout: setLayout,
      getLayout: function () { return wm.layout; },
      getOpen: function () { return wm.open.slice(); },
      destroy: function () {
        alive = false;
        Object.keys(wins).forEach(function (k) {
          var rec = wins[k];
          if (rec.handle && typeof rec.handle.destroy === "function") rec.handle.destroy();
        });
        wins = {};
      },
    };
  }

  window.OpenAWBrowserPanel = { mount: mountBrowser };
  window.OpenAWNexusPanel = { mount: mountNexus };
  window.OpenAWSensePanel = { mount: mountSense };
  window.OpenAWChatPanel = { mount: mountAiChat };
  window.OpenAWAeonPanel = { mount: mountAeon };
  window.OpenAWWorkstation = { mount: mountWorkstation, kinds: workstationKinds, defs: WS_WINDOW_DEFS };
  window.OpenAWRemoteBridge = {
    mintSession: mintSession,
    mountDesktopViewer: mountDesktopViewer,
    mountLiveTerminal: mountLiveTerminal,
  };
  window.OpenAWTerminalsPanel = { mount: mountTerminals };
  window.OpenAWDesktopOS = { mount: mountDesktopOS };
})();
