#!/usr/bin/env python3
"""Generate crisp 1200x630 OpenGraph PNGs and PNG/ICO brand icons for openaw.org.

Renders the canonical public/logos/openaw.svg mark and src/nixmas-data.js schedule
through headless Chromium (Playwright) to produce:
  - public/og.png                          (1200x630 global openAW card)
  - public/og/nixmas.png                   (1200x630 25 Days of Nixmas hub card)
  - public/og/nixmas-day-NN-sealed.png     (1200x630 spoiler-free sealed day card)
  - public/og/nixmas-day-NN-live.png       (1200x630 unlocked live day card)
  - public/icon-512.png, icon-192.png      (square brand icons)
  - public/apple-touch-icon.png            (180x180 opaque iOS icon)
  - public/favicon.ico                     (multi-size 16/32/48 ICO)
"""

from __future__ import annotations

import argparse
import html
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

LAUNCH_UTC = datetime(2027, 1, 1, 16, 0, 0, tzinfo=timezone.utc)  # noqa: UP017

APP_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = APP_DIR / "public"
OG_DIR = PUBLIC_DIR / "og"
LOGO_SVG_PATH = PUBLIC_DIR / "logos" / "openaw.svg"

LOCK_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="15" height="15" '
    'fill="none" stroke="currentColor" stroke-width="2.2" '
    'stroke-linecap="round" stroke-linejoin="round">'
    '<rect x="5" y="11" width="14" height="10" rx="2"/>'
    '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
    "</svg>"
)

UNLOCK_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="15" height="15" '
    'fill="none" stroke="currentColor" stroke-width="2.2" '
    'stroke-linecap="round" stroke-linejoin="round">'
    '<rect x="5" y="11" width="14" height="10" rx="2"/>'
    '<path d="M8 11V7a4 4 0 0 1 7.6-1.7"/>'
    "</svg>"
)

BASE_CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1200px;
  height: 630px;
  overflow: hidden;
  background: #07080B;
  color: #EDF1F7;
  font-family: "Liberation Sans", "DejaVu Sans", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.canvas {
  position: relative;
  width: 1200px;
  height: 630px;
  background:
    radial-gradient(640px 420px at 14% 10%, rgba(232, 178, 74, 0.14), transparent 70%),
    radial-gradient(560px 440px at 88% 84%, rgba(42, 215, 215, 0.10), transparent 72%),
    radial-gradient(500px 360px at 78% 18%, rgba(52, 211, 153, 0.09), transparent 70%),
    #07080B;
  padding: 44px 52px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.grid-bg {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, rgba(255, 255, 255, 0.032) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.032) 1px, transparent 1px);
  background-size: 44px 44px;
  pointer-events: none;
}
.frame {
  position: absolute;
  inset: 18px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 14px;
  pointer-events: none;
}
.top-accent {
  position: absolute;
  top: 18px;
  left: 56px;
  right: 56px;
  height: 2px;
  background: linear-gradient(
    90deg,
    rgba(232,178,74,0) 0%,
    rgba(232,178,74,0.85) 28%,
    rgba(42,215,215,0.75) 72%,
    rgba(42,215,215,0) 100%
  );
  pointer-events: none;
}
.z { position: relative; z-index: 2; }
.mono { font-family: "Source Code Pro", "Liberation Mono", monospace; }
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}
.brand-logo svg {
  width: 48px;
  height: 48px;
  display: block;
  filter: drop-shadow(0 4px 14px rgba(232, 178, 74, 0.28));
}
.brand-name {
  font-size: 27px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #F4F7FC;
  line-height: 1;
}
.brand-name .gold { color: #E8B24A; }
.brand-sub {
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #8E99AD;
  margin-top: 5px;
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  border: 1px solid rgba(255,255,255,0.14);
  background: rgba(12, 14, 19, 0.92);
  color: #D7DFEC;
  white-space: nowrap;
}
.badge-gold {
  border-color: rgba(232, 178, 74, 0.55);
  background: rgba(232, 178, 74, 0.13);
  color: #F6CF7A;
}
.badge-emerald {
  border-color: rgba(52, 211, 153, 0.52);
  background: rgba(52, 211, 153, 0.13);
  color: #6EE7B7;
}
.badge-cyan {
  border-color: rgba(42, 215, 215, 0.45);
  background: rgba(42, 215, 215, 0.11);
  color: #79EFEF;
}
.badge-muted {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: #A8B3C7;
}
.pill-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  border: 1px solid rgba(255,255,255,0.13);
  background: #0C0E13;
  color: #C9D2E3;
}
.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 16px;
  font-size: 14px;
  color: #8E99AD;
}
.footer-url {
  color: #E8B24A;
  font-weight: 600;
  letter-spacing: 0.02em;
}
"""


def load_nixmas_days() -> list[dict]:
    script = (
        'import { NIXMAS_DAYS } from "./src/nixmas-data.js"; '
        "console.log(JSON.stringify(NIXMAS_DAYS));"
    )
    cmd = ["node", "--input-type=module", "-e", script]
    res = subprocess.run(
        cmd,
        cwd=str(APP_DIR),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )
    return json.loads(res.stdout)


def esc(val: object) -> str:
    return html.escape(str(val or ""), quote=True)


def trim_text(text: str, limit: int) -> str:
    clean = " ".join(str(text or "").split())
    if len(clean) <= limit:
        return clean
    cut = clean[: limit - 1].rsplit(" ", 1)[0].rstrip(" ,;:-")
    return cut + "…"


def render_openaw_home_html(logo_svg: str) -> str:
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>{BASE_CSS}
.body-split {{
  display: grid;
  grid-template-columns: 1.48fr 0.92fr;
  gap: 42px;
  align-items: center;
  flex: 1;
  padding: 10px 0 8px;
}}
.eyebrow {{
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #E8B24A;
  margin-bottom: 14px;
}}
h1 {{
  font-size: 52px;
  line-height: 1.07;
  letter-spacing: -0.028em;
  font-weight: 700;
  color: #F6F8FC;
  margin-bottom: 18px;
}}
h1 .accent {{ color: #E8B24A; }}
.lede {{
  font-size: 20px;
  line-height: 1.48;
  color: #A4AEC2;
  margin-bottom: 24px;
  max-width: 610px;
}}
.emblem-card {{
  position: relative;
  height: 368px;
  border-radius: 16px;
  border: 1px solid rgba(232, 178, 74, 0.30);
  background:
    radial-gradient(240px 240px at 50% 44%, rgba(232, 178, 74, 0.22), transparent 72%),
    radial-gradient(200px 200px at 50% 62%, rgba(42, 215, 215, 0.12), transparent 72%),
    #0C0E13;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
}}
.emblem-logo svg {{
  width: 224px;
  height: 224px;
  display: block;
  filter: drop-shadow(0 14px 36px rgba(0, 0, 0, 0.65));
}}
.emblem-caption {{
  font-size: 13px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #9AA6BC;
}}
</style></head>
<body>
<div class="canvas">
  <div class="grid-bg"></div>
  <div class="frame"></div>
  <div class="top-accent"></div>

  <div class="topbar z">
    <div class="brand">
      <div class="brand-logo">{logo_svg}</div>
      <div>
        <div class="brand-name">open<span class="gold">AW</span></div>
        <div class="brand-sub mono">AITHERIUM · OPEN ACCESS WORLD</div>
      </div>
    </div>
    <div class="badge badge-gold mono">AGPL-3.0 · LOCAL-FIRST</div>
  </div>

  <div class="body-split z">
    <div>
      <div class="eyebrow mono">OPEN WEB · SOVEREIGN AI WORKSPACE</div>
      <h1>Open Web Search, Deep Research &amp; <span class="accent">Local Agents.</span></h1>
      <p class="lede">
        Installable open-source apps, composable awpack tools, hosted blogs,
        and open-source communities — free on your own hardware.
      </p>
      <div class="pill-row">
        <span class="badge badge-gold mono">OPEN WEIGHTS</span>
        <span class="badge badge-emerald mono">AWPACK &amp; MCP</span>
        <span class="badge badge-cyan mono">25 DAYS OF NIXMAS</span>
      </div>
    </div>
    <div class="emblem-card">
      <div class="emblem-logo">{logo_svg}</div>
      <div class="emblem-caption mono">OPENAW.ORG · SOVEREIGN PORTAL</div>
    </div>
  </div>

  <div class="footer z mono">
    <span class="footer-url">https://www.openaw.org</span>
    <span>AITHERIUM FOUNDATION · ZERO CLOUD LOCK-IN</span>
  </div>
</div>
</body></html>"""


def render_advent_grid(
    active_day: int | None,
    unlocked: bool,
    all_live: bool = False,
) -> str:
    cells = []
    for n in range(1, 26):
        num = f"{n:02d}"
        if active_day is None:
            if all_live:
                cls = "cell cell-ada" if n == 4 else "cell cell-live"
                label = "ADA ★" if n == 4 else "LIVE"
            elif n == 1:
                cls = "cell cell-live"
                label = "LIVE"
            elif n == 4:
                cls = "cell cell-ada"
                label = "ADA ★"
            else:
                cls = "cell"
                label = "SEALED"
        else:
            if n == active_day:
                if unlocked:
                    cls = "cell cell-active-live"
                    label = "LIVE NOW"
                else:
                    cls = "cell cell-active-sealed"
                    label = "SEALED"
            elif n < active_day:
                cls = "cell cell-live"
                label = "LIVE"
            elif n == 4:
                cls = "cell cell-ada"
                label = "ADA ★"
            else:
                cls = "cell"
                label = "SEALED"
        cells.append(
            f'<div class="{cls}"><span class="cell-num mono">{num}</span>'
            f'<span class="cell-lbl mono">{label}</span></div>'
        )
    return "".join(cells)


NIXMAS_GRID_CSS = """
.body-nixmas {
  display: grid;
  grid-template-columns: 1.24fr 0.96fr;
  gap: 36px;
  align-items: center;
  flex: 1;
  padding: 6px 0;
}
.calendar-panel {
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.11);
  background: rgba(12, 14, 19, 0.94);
  padding: 16px;
}
.cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #8E99AD;
}
.cal-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}
.cell {
  height: 60px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: #10131B;
  padding: 7px 8px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.cell-num {
  font-size: 16px;
  font-weight: 700;
  color: #6B758A;
  line-height: 1;
}
.cell-lbl {
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: #4D5668;
}
.cell-live {
  border-color: rgba(52, 211, 153, 0.38);
  background: linear-gradient(160deg, rgba(52, 211, 153, 0.14), rgba(16, 19, 27, 0.95));
}
.cell-live .cell-num { color: #A7F3D0; }
.cell-live .cell-lbl { color: #34D399; }
.cell-ada {
  border-color: rgba(232, 178, 74, 0.34);
  background: linear-gradient(160deg, rgba(232, 178, 74, 0.11), rgba(16, 19, 27, 0.95));
}
.cell-ada .cell-num { color: #F6CF7A; }
.cell-ada .cell-lbl { color: #D4AF37; }
.cell-active-sealed {
  border: 2px solid #E8B24A;
  background: linear-gradient(155deg, rgba(232, 178, 74, 0.28), rgba(18, 20, 28, 0.98));
  box-shadow: 0 0 0 3px rgba(232, 178, 74, 0.14);
}
.cell-active-sealed .cell-num { color: #FFF3D1; }
.cell-active-sealed .cell-lbl { color: #F6CF7A; }
.cell-active-live {
  border: 2px solid #34D399;
  background: linear-gradient(155deg, rgba(52, 211, 153, 0.30), rgba(16, 22, 26, 0.98));
  box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.16);
}
.cell-active-live .cell-num { color: #ECFDF5; }
.cell-active-live .cell-lbl { color: #6EE7B7; }
"""


def render_nixmas_hub_html(logo_svg: str, launched: bool = False) -> str:
    grid_html = render_advent_grid(None, False, all_live=launched)
    top_badge = (
        '<div class="badge badge-emerald mono">ALL 25 DROPS LIVE · HOMEOS LAUNCHED</div>'
        if launched
        else '<div class="badge badge-gold mono">DEC 7 – DEC 31, 2026 · LAUNCH JAN 1</div>'
    )
    eyebrow = (
        "OFFICIAL LAUNCH · ALL 25 DOORS OPEN"
        if launched
        else "DAILY OPEN DROPS · 16:00 UTC"
    )
    lede = (
        "All twenty-five daily drops across AitherZeal 35B v2, awnix, and awzeal "
        "are unlocked — and HomeOS ($0 Free) is live: your local-first family "
        "desktop &amp; Aither agent."
        if launched
        else "Twenty-five daily drops across AitherZeal 35B v2, awnix, and awzeal — "
        "leading into the Jan 1 launch of HomeOS ($0 Free), "
        "your local-first family desktop &amp; Aither agent."
    )
    cal_right = (
        '<span style="color:#34D399">25 / 25 UNLOCKED · LIVE</span>'
        if launched
        else '<span style="color:#E8B24A">25 DOORS · JAN 1 FINALE</span>'
    )
    third_pill = (
        '<span class="badge badge-cyan mono">LAUNCHED JAN 1, 2027</span>'
        if launched
        else '<span class="badge badge-cyan mono">16:00 UTC DAILY</span>'
    )
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>{BASE_CSS}{NIXMAS_GRID_CSS}
.eyebrow {{
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #E8B24A;
  margin-bottom: 12px;
}}
h1 {{
  font-size: 56px;
  line-height: 1.04;
  letter-spacing: -0.028em;
  font-weight: 700;
  color: #F6F8FC;
  margin-bottom: 16px;
}}
h1 .gold {{ color: #E8B24A; }}
h1 .emerald {{ color: #34D399; }}
.lede {{
  font-size: 19px;
  line-height: 1.46;
  color: #A4AEC2;
  margin-bottom: 22px;
}}
</style></head>
<body>
<div class="canvas">
  <div class="grid-bg"></div>
  <div class="frame"></div>
  <div class="top-accent"></div>

  <div class="topbar z">
    <div class="brand">
      <div class="brand-logo">{logo_svg}</div>
      <div>
        <div class="brand-name">open<span class="gold">AW</span></div>
        <div class="brand-sub mono">AITHERIUM · 25 DAYS OF NIXMAS</div>
      </div>
    </div>
    {top_badge}
  </div>

  <div class="body-nixmas z">
    <div>
      <div class="eyebrow mono">{eyebrow}</div>
      <h1>25 Days of <span class="gold">Nixmas</span> <span class="emerald">2026.</span></h1>
      <p class="lede">{lede}</p>
      <div class="pill-row">
        <span class="badge badge-gold mono">HOMEOS · $0 FREE</span>
        <span class="badge badge-emerald mono">APACHE-2.0 WEIGHTS</span>
        {third_pill}
      </div>
    </div>

    <div class="calendar-panel">
      <div class="cal-head mono">
        <span>ADVENT SCHEDULE</span>
        {cal_right}
      </div>
      <div class="cal-grid">{grid_html}</div>
    </div>
  </div>

  <div class="footer z mono">
    <span class="footer-url">https://www.openaw.org/nixmas</span>
    <span>25 DAYS OF NIXMAS · OPEN ACCESS WORLD</span>
  </div>
</div>
</body></html>"""


def render_nixmas_day_html(logo_svg: str, day: dict, unlocked: bool) -> str:
    n = int(day["day"])
    num = f"{n:02d}"
    date_label = day["date_label"]
    category = day.get("category") or "Drop"
    special_badge = day.get("special_badge") or ""
    bonus_badge = day.get("bonus_badge") or ""
    grid_html = render_advent_grid(n, unlocked)

    if unlocked:
        top_badge = (
            f'<div class="badge badge-emerald mono">{UNLOCK_SVG}'
            f"<span>DAY {num} · UNLOCKED · {esc(date_label)}</span></div>"
        )
        eyebrow = f"UNLOCKED DROP · {date_label.upper()} · {category.upper()}"
        eyebrow_color = "#34D399"
        headline = trim_text(day["title"], 68)
        headline_size = 38 if len(headline) > 42 else 44
        raw_summary = day.get("deliverable") or day.get("description") or day.get("teaser")
        summary = trim_text(raw_summary, 148)
        chips = [str(s) for s in (day.get("specs") or [])[:3]]
        status_footer = f"DOOR {num} UNLOCKED · OPENAW.ORG"
    else:
        top_badge = (
            f'<div class="badge badge-gold mono">{LOCK_SVG}'
            f"<span>DAY {num} · SEALED · UNLOCKS {esc(date_label)}</span></div>"
        )
        eyebrow = f"SEALED NIXMAS DROP · {category.upper()} · 16:00 UTC"
        eyebrow_color = "#E8B24A"
        headline = f"Day {n} of 25 Days of Nixmas"
        headline_size = 46
        summary = trim_text(day.get("teaser") or "", 158)
        chips = [f"UNLOCKS {date_label.upper()} · 16:00 UTC", f"CATEGORY: {category.upper()}"]
        status_footer = f"SEALED UNTIL {date_label.upper()} 16:00 UTC"

    extra_badges = []
    if special_badge:
        spec_txt = esc(trim_text(special_badge, 36))
        extra_badges.append(f'<span class="badge badge-gold mono">★ {spec_txt}</span>')
    if bonus_badge:
        bonus_txt = esc(trim_text(bonus_badge, 32))
        extra_badges.append(f'<span class="badge badge-cyan mono">{bonus_txt}</span>')

    chips_html = "".join(f'<span class="chip mono">{esc(trim_text(c, 34))}</span>' for c in chips)
    extra_row = (
        f'<div class="pill-row" style="margin-bottom:12px">{"".join(extra_badges)}</div>'
        if extra_badges
        else ""
    )

    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>{BASE_CSS}{NIXMAS_GRID_CSS}
.eyebrow {{
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: {eyebrow_color};
  margin-bottom: 10px;
}}
h1 {{
  font-size: {headline_size}px;
  line-height: 1.09;
  letter-spacing: -0.025em;
  font-weight: 700;
  color: #F6F8FC;
  margin-bottom: 14px;
}}
.summary {{
  font-size: 18.5px;
  line-height: 1.46;
  color: #A8B3C7;
  margin-bottom: 18px;
}}
</style></head>
<body>
<div class="canvas">
  <div class="grid-bg"></div>
  <div class="frame"></div>
  <div class="top-accent"></div>

  <div class="topbar z">
    <div class="brand">
      <div class="brand-logo">{logo_svg}</div>
      <div>
        <div class="brand-name">open<span class="gold">AW</span></div>
        <div class="brand-sub mono">AITHERIUM · 25 DAYS OF NIXMAS</div>
      </div>
    </div>
    {top_badge}
  </div>

  <div class="body-nixmas z">
    <div>
      {extra_row}
      <div class="eyebrow mono">{esc(eyebrow)}</div>
      <h1>{esc(headline)}</h1>
      <p class="summary">{esc(summary)}</p>
      <div class="pill-row">{chips_html}</div>
    </div>

    <div class="calendar-panel">
      <div class="cal-head mono">
        <span>DOOR {num} / 25</span>
        <span style="color:{eyebrow_color}">{esc(date_label.upper())} · 16:00 UTC</span>
      </div>
      <div class="cal-grid">{grid_html}</div>
    </div>
  </div>

  <div class="footer z mono">
    <span class="footer-url">https://www.openaw.org/nixmas/day/{n}</span>
    <span>{esc(status_footer)}</span>
  </div>
</div>
</body></html>"""


def optimize_png(path: Path, opaque_rgb: bool = True) -> int:
    with Image.open(path) as im:
        out = im.convert("RGB") if opaque_rgb else im.convert("RGBA")
        out.save(path, format="PNG", optimize=True, compress_level=9)
    return path.stat().st_size


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Build openAW OG cards and icons.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--launched",
        action="store_true",
        help="Force post-Jan-1 launched Nixmas hub OG card.",
    )
    group.add_argument(
        "--pre-launch",
        action="store_true",
        help="Force pre-Jan-1 countdown Nixmas hub OG card.",
    )
    args = parser.parse_args(argv)
    if args.launched:
        is_launched = True
    elif args.pre_launch:
        is_launched = False
    else:
        is_launched = datetime.now(timezone.utc) >= LAUNCH_UTC  # noqa: UP017

    OG_DIR.mkdir(parents=True, exist_ok=True)
    logo_svg = LOGO_SVG_PATH.read_text(encoding="utf-8").strip()
    days = load_nixmas_days()
    assert len(days) == 25, f"Expected 25 Nixmas days, got {len(days)}"

    total_bytes = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        # 1. Render brand icons (512, 192, 180 apple-touch, multi-size favicon.ico)
        icon_page = browser.new_page(viewport={"width": 512, "height": 512}, device_scale_factor=1)
        logo_512_svg = logo_svg.replace('width="64" height="64"', 'width="512" height="512"')
        icon_html = (
            '<!doctype html><html>'
            '<body style="margin:0;width:512px;height:512px;background:transparent;">'
            f'<div style="width:512px;height:512px">{logo_512_svg}</div>'
            "</body></html>"
        )
        icon_page.set_content(icon_html)
        icon512 = PUBLIC_DIR / "icon-512.png"
        icon_page.screenshot(path=str(icon512), omit_background=True)
        optimize_png(icon512, opaque_rgb=False)

        with Image.open(icon512) as base_icon:
            base_rgba = base_icon.convert("RGBA")
            base_rgba.resize((192, 192), Image.Resampling.LANCZOS).save(
                PUBLIC_DIR / "icon-192.png", format="PNG", optimize=True, compress_level=9
            )
            # iOS apple-touch-icon requires opaque background
            apple_bg = Image.new("RGBA", (180, 180), (7, 8, 11, 255))
            apple_icon = base_rgba.resize((180, 180), Image.Resampling.LANCZOS)
            apple_bg.alpha_composite(apple_icon)
            apple_bg.convert("RGB").save(
                PUBLIC_DIR / "apple-touch-icon.png", format="PNG", optimize=True, compress_level=9
            )
            # Multi-size favicon.ico (16, 32, 48)
            base_rgba.save(
                PUBLIC_DIR / "favicon.ico",
                format="ICO",
                sizes=[(16, 16), (32, 32), (48, 48)],
            )
        icon_page.close()

        # 2. Render 1200x630 OG cards
        page = browser.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)

        def snap(doc_html: str, out_path: Path) -> int:
            page.set_content(doc_html)
            page.screenshot(path=str(out_path))
            return optimize_png(out_path, opaque_rgb=True)

        total_bytes += snap(render_openaw_home_html(logo_svg), PUBLIC_DIR / "og.png")
        total_bytes += snap(
            render_nixmas_hub_html(logo_svg, launched=is_launched),
            OG_DIR / "nixmas.png",
        )

        for day in days:
            n = int(day["day"])
            total_bytes += snap(
                render_nixmas_day_html(logo_svg, day, unlocked=False),
                OG_DIR / f"nixmas-day-{n:02d}-sealed.png",
            )
            total_bytes += snap(
                render_nixmas_day_html(logo_svg, day, unlocked=True),
                OG_DIR / f"nixmas-day-{n:02d}-live.png",
            )

        page.close()
        browser.close()

    print(
        f"Generated og.png, og/nixmas.png, 50 per-day Nixmas OG PNGs, and 4 brand icons "
        f"({total_bytes / 1024:.1f} KiB total OG cards)."
    )


if __name__ == "__main__":
    main()
