// openAW /core one-pager & interactive AitherOS stack demo (zero inline scripts for strict CSP)
const pills = Array.from(document.querySelectorAll("[data-filter]"));
const sections = Array.from(document.querySelectorAll("[data-tier]"));

function applyFilter(mode) {
  for (const btn of pills) {
    const active = btn.dataset.filter === mode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  for (const sec of sections) {
    const show = mode === "all" || sec.dataset.tier === mode;
    sec.classList.toggle("is-hidden", !show);
  }
}

for (const btn of pills) {
  btn.addEventListener("click", () => applyFilter(btn.dataset.filter || "all"));
}

const printBtn = document.getElementById("btn-print");
if (printBtn) {
  printBtn.addEventListener("click", () => window.print());
}

for (const btn of document.querySelectorAll("[data-copy]")) {
  btn.addEventListener("click", async () => {
    const text = btn.getAttribute("data-copy") || "";
    try {
      await navigator.clipboard.writeText(text);
      const prev = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = prev; }, 1600);
    } catch {
      btn.textContent = "Select & Copy";
    }
  });
}

// Interactive AitherOS stack demo (awnix -> awsh -> awdk -> Aither daemon)
const DEMOS = {
  awnix: {
    title: "awnix — immutable bootc OS & LAN PXE bare-metal kernel",
    caption: "Boots bare metal over LAN via awboot or imports into WSL2 in one line — zero cloud dependency.",
    lines: [
      "$ awboot host pxe-once 9c:bf:0d:02:47:dd --image awnix-hypr",
      "  ✓ armed awnix0 (x86_64) -> http://192.168.1.112:8141/boot/9c:bf:0d:02:47:dd.ipxe",
      "$ # Plug laptop into Gigabit LAN -> UEFI PXE -> iPXE -> OCI bootc stream",
      "  [proxydhcp] mac=9c:bf:0d:02:47:dd ipxe=True -> awnix-hypr (6.19.14-fc42)",
      "  [http] streaming container.tar 2087M @ 105 MB/s (19s) -> /tmp/awnix-container",
      "  [bootc] switched to localhost/awnix-hypr:latest · Hyprland + awnode + awsh ready",
      "$ uname -sr && systemctl is-active awnode.service awsh.service",
      "  Linux 6.19.14-108.fc42.x86_64",
      "  active  active"
    ]
  },
  awsh: {
    title: "awsh × Gemini Neon + local awzeal — self-extending OS cockpit",
    caption: "Work on your own OS live inside awnix: plug in local AitherZeal ($0) or frontier brains like Gemini Neon behind awgit leases and bootc rollback.",
    lines: [
      "$ awsh --preset hybrid-neon --cwd ~/dev/AitherOS",
      "  os:        awnix-hypr (immutable bootc · greenboot atomic rollback armed)",
      "  local:     aitherzeal-35b (:8150 · RTX 5090 / DGX Spark · $0)",
      "  frontier:  google/gemini-4-neon (BYOK closer via AitherRouter)",
      "$ awsh solve --preset hybrid-neon \"extend awnix sleep-guard & wire new awpack\"",
      "  [awgit]    lease acquired -> edited systemd drop-in + pack manifest",
      "  [ignis]    pytest + live smoke checks PASSED · 0 silent no-ops",
      "$ awsh wake add --cron \"0 8 * * *\" --executor agent --report-relay \"#decisions\" \"daily cluster health\""
    ]
  },
  awdk: {
    title: "awdk — local-first Python agent SDK, packs & routed MCP",
    caption: "Your Python-equivalent SDK for building, validating, and shipping verifiable agent tool packs.",
    lines: [
      "$ curl -fsSL https://a30.sh/awsh | sh   # or Windows: irm a30.run/awsh | iex",
      "  ✓ hardware detected: RTX 5090 (32 GB) + DGX Spark mesh peer (121 GB)",
      "  ✓ awnode local MCP bound on :8182 (41 core tools · GPU, Ollama/vLLM, ComfyUI, fs)",
      "  ✓ MCP Portal catalog synced (2,500+ ecosystem tools unlocked via Aither Pass / packs / Enterprise)",
      "$ adk pack enable aitherbrowser",
      "  ✓ aitherbrowser@0.1.0 (12 pilot_* tools, local Chromium on :8132)",
      "$ adk pack search research",
      "  • deep-research@1.0.0  [Premium · $39 Lifetime / $29/mo]  aitherium.com/shop"
    ]
  },
  aither: {
    title: "Aither — default spirit, orchestrator & awdk background daemon",
    caption: "Always-on local daemon: routes to specialist agents, pops Decision Cards on your desk, never begs for permission.",
    lines: [
      "$ adk status",
      "  spirit: Aither (Prime Orchestrator)  pid=4182  uptime=14d 06h",
      "  mesh:   10.77.0.0/16 (WireGuard)     peers=4 online (desktop, spark, awnix0, dmz)",
      "  voice:  chatterbox:aither (:8084)    desk: awdesk (:47931) connected",
      "$ adk decide ask --summary \"Promote openaw.org/core to production?\" \\",
      "    --option \"ship|Ship to www.openaw.org|Live in 8s\" --recommend ship",
      "  [awdesk] Decision Card delivered -> desktop + phone + #decisions",
      "  [owner]  selected: ship  (1.4s)",
      "  [aither] deploying www.openaw.org/core -> HTTP 200 verified."
    ]
  }
};

const demoTabs = Array.from(document.querySelectorAll("[data-demo]"));
const demoTitle = document.getElementById("demo-title");
const demoOutput = document.getElementById("demo-output");
const demoCaption = document.getElementById("demo-caption");
const demoReplay = document.getElementById("demo-replay");
let currentDemo = "awnix";
let timerId = null;

function playDemo(key) {
  const spec = DEMOS[key] || DEMOS.awnix;
  currentDemo = key;
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
  for (const tab of demoTabs) {
    const active = tab.dataset.demo === key;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  }
  if (demoTitle) demoTitle.textContent = spec.title;
  if (demoCaption) demoCaption.textContent = spec.caption;
  if (!demoOutput) return;

  demoOutput.textContent = "";
  let idx = 0;
  timerId = setInterval(() => {
    if (idx >= spec.lines.length) {
      clearInterval(timerId);
      timerId = null;
      return;
    }
    demoOutput.textContent += (idx > 0 ? "\n" : "") + spec.lines[idx];
    idx += 1;
  }, 110);
}

for (const tab of demoTabs) {
  tab.addEventListener("click", () => playDemo(tab.dataset.demo || "awnix"));
}
if (demoReplay) {
  demoReplay.addEventListener("click", () => playDemo(currentDemo));
}
playDemo("awnix");
