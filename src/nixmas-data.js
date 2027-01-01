// Canonical 25 Days of Nixmas (2026) schedule + Jan 1, 2027 Launch Finale.
// Built directly on openAW's world_events backbone (source = "nixmas-2026").

export const NIXMAS_SOURCE = "nixmas-2026";

export const NIXMAS_LAUNCH = {
  id: "nixmas-2026-launch",
  external_id: "launch-2027",
  date_label: "Jan 1, 2027",
  starts_at: "2027-01-01T16:00:00Z",
  ends_at: "2027-01-01T18:00:00Z",
  project_slug: "openaw",
  category: "Launch",
  title: "HomeOS ($0 Free) Public Beta Access + 10-Headed Hydra Preview (UprizeOS)",
  subtitle: "Nixmas Finale: HomeOS Beta Access ($0 Free) + Completed 10-Headed Hydra Preview for Upcoming UprizeOS",
  description: "25 Days of Nixmas closes with Public Beta Access to HomeOS ($0 Free, local-first desktop + openAW/a30.sh search + Aither Android v1.9.50) plus the completed 10-Headed OccupySaaS Hydra preview (Datawell, Whisperwell, Greetwell, SignXLine) for upcoming UprizeOS (not yet released).",
  location_url: "https://home.aitherium.com",
  pricing: {
    homeos: {
      name: "HomeOS (Beta Access)",
      tier: "Free · Beta Access",
      price: "$0",
      summary: "Public Beta Access: immutable awnix base desktop + openAW & a30.sh unified search + family apps + Aither Android v1.9.50 + local Aither agent. Local-first, zero cloud lock-in."
    },
    included_apps: [
      { id: "family_hub", name: "HomeOS Family Hub (Beta)", price: "Included", cadence: "local-first", summary: "Shared family calendar, private household inbox, reminders, family tasks, and Headscale mesh devices." },
      { id: "a30_search", name: "openAW + a30.sh Unified Search", price: "Included", cadence: "local-first", summary: "Live cited web research plus private search across your own spaces, files, memory, and mesh peers." },
      { id: "local_agent", name: "Local Aither Agent + Android v1.9.50", price: "Included", cadence: "local-first", summary: "Household AI companion on open weights with approval gates, live Pixel Fairy alerts, and signed receipts." },
      { id: "hydra_preview", name: "10-Headed Hydra (UprizeOS Preview)", price: "Preview · Not Released", cadence: "not for prod", summary: "OccupySaaS Well Series (Datawell, Whisperwell, Greetwell) + SignXLine 2nd preview complete the 10-head suite ahead of UprizeOS." }
    ]
  }
};

export const NIXMAS_FEATURED_DROP = {
  id: "aitherzeal-35b-v3",
  badge: "LIVE LAUNCH MODEL · JAN 1, 2027 · APACHE-2.0",
  title: "AitherZeal 35B v3 & Bonsai 2.5 27B (Live Fleet)",
  summary: "Live sovereign local fleet powered by AitherZeal 35B v3 (1M context, native vision + PLE + dflash2 + 8 awseal LoRAs), AitherZeal 35B Engineer Mixed, and Bonsai 2.5 27B — plus browser WebGPU & edge AitherBits 4B.",
  variants: [
    {
      id: "aitherzeal-35b-v3",
      tier: "Workstation · 1M Context",
      name: "AitherZeal 35B v3 (PTQ1_0-MoTE)",
      footprint: "RTX 5090 · 1M ctx",
      precision: "1-bit PTQ1_0-MoTE · PLE + dflash2",
      highlight: "Live primary local model with native vision, 8 awseal LoRAs & 1M context",
      url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE",
      cta: "Hugging Face"
    },
    {
      id: "aitherzeal-35b-engineer-mixed",
      tier: "DGX Spark · Engineering",
      name: "AitherZeal 35B Engineer Mixed",
      footprint: "DGX Spark · 1M ctx",
      precision: "Mixed precision · 8 LoRAs",
      highlight: "Dedicated engineering & code-review companion in the load-balanced aither-awzeal-pool",
      url: "https://github.com/Aitherium/aitherkvcache/releases/tag/aitherzeal-35b-v2-128e-ptq1-mote",
      cta: "Release Weights"
    },
    {
      id: "bonsai2.5-27b",
      tier: "Compact Workstation / Spark",
      name: "Ternary Bonsai 2.5 27B (PQ2_0)",
      footprint: "DGX Spark / 24 GB GPU",
      precision: "2-bit ternary PQ2_0",
      highlight: "Live high-throughput ternary companion model alongside AitherZeal 35B v3",
      url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-LB2-v2",
      cta: "Hugging Face"
    },
    {
      id: "aitherbits-4b",
      tier: "Phone / CPU-Only Edge",
      name: "AitherBits 4B (0 PLE)",
      footprint: "2.39 GiB GGUF",
      precision: "1.75 bpw ternary · Q8_0 attn",
      highlight: "51 tok/s WebGPU · 222 MiB RAM in 31 KB freestanding WASM SIMD128",
      url: "https://huggingface.co/Aitherium/AitherBits-4B-v2-PTQ1_0",
      cta: "Hugging Face"
    }
  ],
  links: [
    { label: "Try Live in Browser (aitherium.com/os)", url: "https://aitherium.com/os", primary: true },
    { label: "Multi-Turn Field Notes & Live 72h Receipts (qwen4-35b.a30.run)", url: "https://qwen4-35b.a30.run/" },
    { label: "1-Bit vs. 4-Bit on DGX Spark (+13.1 pts)", url: "https://blog.aitherium.com/blog/aitherzeal-1bit-vs-qwen4-4bit-dgx-spark-and-fusion-coding" },
    { label: "35B MoE in a Browser Tab (vs. Bonsai)", url: "https://blog.aitherium.com/blog/running-35b-moe-in-browser-webgpu-awzeal-vs-prismml-bonsai" },
    { label: "Dec 7 v2 Capstone Release Archive", url: "https://blog.aitherium.com/blog/aitherzeal-35b-v2-and-aitherbits-4b-capstone-release" }
  ]
};

export const NIXMAS_DAYS = [
  {
    day: 1,
    external_id: "day-01",
    date_label: "Dec 7",
    starts_at: "2026-12-07T16:00:00Z",
    ends_at: "2026-12-07T17:00:00Z",
    project_slug: "openaw",
    category: "Launch",
    teaser: "AitherZeal 35B v2 open-weight drop + 60s launch trailer for HomeOS, the free family desktop.",
    title: "25 Days of Nixmas Begins — HomeOS + AitherZeal 35B v2",
    description: "Day 1 kicks off the 25-day countdown to HomeOS ($0 Free, local-first desktop on Jan 1) with Apache-2.0 open weights for AitherZeal 35B v2 and AitherBits 4B v2.",
    highlights: [
      "256E Ternary (8.81 GiB GPU) — 1M context, 168-179 tok/s lossless MTP, native vision",
      "128E Laptop (5.49 GiB GPU) — 55-73 tok/s single-stream on 12 GB GPUs",
      "Sub-1-Bit LB2 (5.21 GiB) — 20.88 tok/s inside a Chromium WebGPU tab",
      "AitherBits 4B v2 (2.39 GiB) — 51 tok/s WebGPU or 222 MiB RAM in 31 KB WASM"
    ],
    deliverable: "60s HomeOS Trailer (16:9 + 9:16) + Open Weights",
    media_url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-16x9.mp4?v=20261207h",
    video_url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-16x9.mp4?v=20261207h",
    video_vertical_url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-9x16.mp4?v=20261207h",
    poster_url: "/media/nixmas-day01-trailer-poster.jpg?v=980d482b",
    video_duration: "60s",
    location_url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE",
    cta_label: "Get AitherZeal 35B v2",
    specs: ["8.81 GiB 256E Ternary", "5.49 GiB 128E Laptop", "5.21 GiB WebGPU LB2", "2.39 GiB AitherBits 4B"],
    links: [
      { label: "Try Live in Browser (aitherium.com/os)", url: "https://aitherium.com/os" },
      { label: "AitherZeal 35B v2 (256E + Vision) · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE" },
      { label: "60s Launch Trailer (16:9 MP4)", url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-16x9.mp4?v=20261207h" },
      { label: "Multi-Turn Field Notes (qwen4-35b)", url: "https://qwen4-35b.a30.run/" },
      { label: "Launch Trailer Vertical (9:16 MP4)", url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-9x16.mp4?v=20261207h" },
      { label: "AitherZeal 35B v2 WebGPU LB2 · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-LB2-v2" },
      { label: "AitherBits 4B v2 WebGPU / WASM · HF", url: "https://huggingface.co/Aitherium/AitherBits-4B-v2-PTQ1_0" },
      { label: "1-Bit vs. 4-Bit on DGX Spark (+13.1)", url: "https://blog.aitherium.com/blog/aitherzeal-1bit-vs-qwen4-4bit-dgx-spark-and-fusion-coding" },
      { label: "35B MoE in a Browser Tab (vs. Bonsai)", url: "https://blog.aitherium.com/blog/running-35b-moe-in-browser-webgpu-awzeal-vs-prismml-bonsai" },
      { label: "Explore s/openaw", url: "https://www.openaw.org/s/openaw" }
    ]
  },
  {
    day: 2,
    external_id: "day-02",
    date_label: "Dec 8",
    starts_at: "2026-12-08T16:00:00Z",
    ends_at: "2026-12-08T17:00:00Z",
    project_slug: "aitherium",
    category: "OS",
    bonus_badge: "BONUS DROP · SWARM10K",
    bonus_status: "bonus",
    bonus_title: "Swarm10K — 11,068 Zero-Libc Security Agents in 23s ($0)",
    bonus_summary: "Zero-libc 13.4 KB WASM / 14.8 KB static ELF security agents swept 100% of live AitherThreatFeed across Cloudflare Edge, 20 GHA runners, and local silicon for $0.",
    bonus_highlights: [
      "11,068 agents in 23s — 5K Cloudflare Edge, 3K GHA (21/21 green), 3,068 local",
      "10.04s mean MTTP — live RED->PATCH->GREEN at 42.5 tok/s B=1 with awpatch/awpack",
      "Ed25519 awseal rollout — signed endpoint patches with prod approval gates",
      "Live visualizers — 30fps WebGL ShadowBroker globe, 60fps swarm & Agent #11,069"
    ],
    bonus_url: "https://swarm10k.agentvs.ai/",
    bonus_cta: "Launch Swarm10K & Agent #11,069",
    teaser: "One command from Windows to immutable awnix Linux — plus Swarm10K (11,068 zero-libc agents).",
    title: "Goodbye Windows, Hello awnix",
    description: "Drop into immutable awnix Linux in one line via Windows Goodbye (WSL2 import or bootc ISO) — SHA-256 verified, zero reboot for WSL2, and cleanly reversible.",
    quick_cmd: "irm a30.run/goodbye | iex",
    highlights: [
      "Windows Goodbye — 1-line WSL2 import, zero reboot, reversible uninstall",
      "Bare-metal bootc ISO — atomic updates with automatic greenboot rollback",
      "Clean AI workstation — zero telemetry tax, ready for local GPU inference"
    ],
    deliverable: "45s Short + 1-Liner WSL2/ISO + Swarm10K Bonus",
    media_url: "https://www.openaw.org/nixmas/day/2",
    location_url: "https://aitherium.github.io/awnix/",
    cta_label: "Meet awnix",
    specs: ["WSL2 1-Liner + bootc ISO", "11,068 Agents · 23s · $0", "10.04s Mean MTTP", "awpatch · Ed25519 awseal"],
    links: [
      { label: "Meet awnix", url: "https://aitherium.github.io/awnix/" },
      { label: "Swarm10K Visualizer & Agent #11,069", url: "https://swarm10k.agentvs.ai/" },
      { label: "Blog: 11,068 Agents -> Autonomous SOC", url: "https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker" },
      { label: "ShadowBroker 30fps WebGL Globe", url: "https://aithernet.aitherium.com/" },
      { label: "Live 60fps Global Swarm Stage", url: "https://live.agentvs.ai/?stage=swarm" },
      { label: "Public 21/21 GREEN GHA Run", url: "https://github.com/Aitherium/awrun/actions/runs/47960898340" },
      { label: "Hugging Face: Awzeal MicroSec Runtime & SKILL.md", url: "https://huggingface.co/Aitherium/awzeal-microsec" },
      { label: "Hugging Face: 11,068 Signed Receipts Dataset", url: "https://huggingface.co/datasets/Aitherium/awzeal-microsec-11068-receipts" },
      { label: "Swarm10K Receipts (swarm10k.a30.run)", url: "https://swarm10k.a30.run/" },
      { label: "Zero-Libc One-Liner (a30.sh/microsec)", url: "https://a30.sh/microsec" },
      { label: "Swarm100K Global Grid (105K Agents)", url: "https://swarm100k.agentvs.ai/" },
      { label: "Swarm100K 51/51 GREEN GHA (#49527253768)", url: "https://github.com/Aitherium/awrun/actions/runs/49527253768" },
      { label: "AgentVS SecBench (Ed25519 Head-to-Head)", url: "https://agentvs.ai/secbench" },
      { label: "AitherZeal-35B-v2-128E GGUF (Hugging Face)", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE/blob/main/AitherZeal-35B-v2-128E-PTQ1_0-MoTE.gguf" },
      { label: "Aitherium/awpack Official ToolPacks", url: "https://github.com/Aitherium/awpack" },
      { label: "awnix-hw 4-OEM GHA Swarm (#49527733426)", url: "https://github.com/Aitherium/awnix/actions/runs/49527733426" },
      { label: "Aitherium/awrun Source Repo", url: "https://github.com/Aitherium/awrun" },
      { label: "Windows Goodbye (a30.run/goodbye)", url: "https://a30.run/goodbye" },
      { label: "Safe Windows Debloat (a30.run/debloat)", url: "https://a30.run/debloat" },
      { label: "AI Disk Prospector (a30.run/prospect)", url: "https://a30.run/prospect" },
      { label: "AWDK 1-Liner (a30.run/awdk)", url: "https://a30.run/awdk" },
      { label: "Public One-Liner Catalog", url: "https://index.aitherium.com/catalog/" },
      { label: "awnix Source Repo (GitHub)", url: "https://github.com/Aitherium/awnix" },
      { label: "11,068-Agent Launch Breakdown", url: "https://blog.aitherium.com/blog/11068-zero-libc-security-agents-23-seconds-zero-dollars" },
      { label: "Swarm10K Engineering Blog", url: "https://swarm10k.agentvs.ai/blog" }
    ]
  },
  {
    day: 3,
    external_id: "day-03",
    date_label: "Dec 9",
    starts_at: "2026-12-09T16:00:00Z",
    ends_at: "2026-12-09T17:00:00Z",
    project_slug: "aitherium",
    category: "Inference",
    bonus_badge: "BONUS DROP · 3-PLANE RUST CORE",
    bonus_status: "bonus",
    bonus_title: "Zero-Python 3-Plane Rust Core (x86_64 & ARM64)",
    bonus_summary: "Evicted Python from the AitherOS hot path with three isolated Rust binaries for RTX 5090 (x86_64) and DGX Spark GB10 (ARM64) — 98.6x less P2+P3 core RAM.",
    bonus_highlights: [
      "Plane 1 awzeal-d (GPLv3, 3.45 MiB) — 174.37 tok/s median / 179.08 peak B=1, 140 ms TTFT",
      "Plane 2 aither-trustd (Apache-2.0) — 11.07 / 8.06 MiB RSS (44.1x less), 82 us egress",
      "Plane 3 aither-opsd (Apache-2.0) — 12.47 / 8.25 MiB RSS (147x less), 7,493 req/s",
      "Hardened release — 250/250 SIGKILL WAL parity, SHA256SUMS, SPDX + CycloneDX SBOMs"
    ],
    bonus_url: "https://awzeal.a30.run/",
    bonus_cta: "Inspect Live GPU Receipts",
    teaser: "Free local awzeal v1.0.0 CUDA runtime + Zero-Python 3-Plane Rust Core (98.6x less core RAM).",
    title: "awzeal v1.0.0 + Zero-Python 3-Plane Rust Core",
    description: "Run our free local awzeal v1.0.0 CUDA runtime in 60 seconds on RTX 30/40/50, A100, or DGX Spark GB10 — zero Python deps, zero telemetry, 127.0.0.1:8126.",
    quick_cmd: "curl -fsSL https://a30.sh/awzeal | sh",
    highlights: [
      "--laptop-8gb mode — 7.76 GiB total RAM+VRAM via SSD-LRU PLE cache (0 bit diffs)",
      "Lossless spec-decode — 236 MiB PTQ1_0 MTP drafter + 1M-token TurboQuant KV cache",
      "Multi-arch native — auto-detects x86_64 & ARM64 with drop-in bare-metal Quadlets"
    ],
    deliverable: "awzeal v1.0.0 + 3-Plane Rust Core (x86_64 & ARM64)",
    media_url: "https://www.openaw.org/nixmas/day/3",
    location_url: "https://awzeal.a30.run/",
    cta_label: "Open Day 3 Receipts",
    specs: ["174.37 tok/s RTX 5090 B=1", "98.6x Less Core RAM", "x86_64 + DGX Spark ARM64", "0 Python Deps · SBOMs"],
    links: [
      { label: "Blog: Evicting Python From Hot Path", url: "https://blog.aitherium.com/blog/zero-python-3-plane-rust-core" },
      { label: "Live GPU & Spark Receipts (awzeal)", url: "https://awzeal.a30.run/" },
      { label: "Multi-Arch 1-Liner (a30.sh/awzeal)", url: "https://a30.sh/awzeal" },
      { label: "Plane 1: awzeal-core v1.4.0 (GPLv3)", url: "https://github.com/Aitherium/awzeal-core/releases/tag/v1.4.0" },
      { label: "Planes 2 & 3: trustd + opsd v1.1.0", url: "https://github.com/Aitherium/awdk/releases/tag/aither-native-planes-v1.1.0" },
      { label: "Download awzeal v1.0.0 CUDA Runtime", url: "https://github.com/Aitherium/awdk/releases/tag/awzeal-v1.0.0" },
      { label: "Install AWDK in 1 Line (a30.sh/awdk)", url: "https://a30.sh/awdk" },
      { label: "AitherZeal 35B v2 Weights · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE" },
      { label: "236 MiB 1207 MTP Drafter Weights", url: "https://github.com/Aitherium/aitherkvcache/releases/tag/aitherzeal-35b-v2-mtp-1207" },
      { label: "Local AI Stack Ranked Benchmark", url: "https://blog.aitherium.com/blog/local-ai-stack-ranked-aitherzeal-vs-looped-qwen4-omlx-inkling-bonsai" },
      { label: "Full Capstone Release", url: "https://blog.aitherium.com/blog/aitherzeal-35b-v2-and-aitherbits-4b-capstone-release" }
    ]
  },
  {
    day: 4,
    external_id: "day-04",
    date_label: "Dec 10",
    starts_at: "2026-12-10T16:00:00Z",
    ends_at: "2026-12-10T17:00:00Z",
    project_slug: "aitherium",
    category: "Special · Birthday",
    special: true,
    special_badge: "Ada Lovelace Day · Aither's Birthday",
    teaser: "Ada Lovelace's birthday (Dec 10, 1815) & Aither's birthday — origin essay, /noteg & Router.",
    title: "Ada Lovelace Day & Aither's Birthday",
    description: "Honoring Ada Lovelace (born Dec 10, 1815, author of Note G) and Aither's official birthday — celebrating the first programmer and Aither's origin as an adult AI partner.",
    highlights: [
      "Origin essay — why David gave his first agent Ada Lovelace's birthday",
      "/noteg tribute — interactive 1843 Bernoulli algorithm showcase",
      "Birthday bonus: Sovereign Router — local GPU + cloud failover with zero 429 tax",
      "Birthday audio teaser: 'Ternary Blood' (Track 02 from the Day 25 NYE Sovereign Mixtape)"
    ],
    deliverable: "Origin Essay + /noteg + Sovereign Router + Ternary Blood Teaser",
    audio_preview: {
      badge: "BIRTHDAY AUDIO TEASER · TRACK 02/06",
      title: "Ternary Blood (The Model Family)",
      subtitle: "126 BPM · 8A (Am) · Full 16:09 Sovereign Mixtape unlocks Day 25 (Dec 31)",
      src: "https://nixmas-mixtape.a30.run/media/02_ternary_blood.mp3",
      cover_url: "https://nixmas-mixtape.a30.run/media/cover.jpg",
      download_label: "Download MP3"
    },
    interactive_widget: "noteg",
    media_url: "https://www.openaw.org/nixmas/day/4",
    location_url: "https://blog.aitherium.com/blog/ada-lovelace-day-and-aithers-birthday",
    cta_label: "Read the Birthday Essay",
    specs: [
      "Ada Lovelace · Dec 10, 1815",
      "Note G · 1843 Algorithm",
      "Aither's Birthday · Dec 10",
      "Bonus: Router + Ternary Blood Teaser"
    ],
    links: [
      { label: "Stream Birthday Teaser: Ternary Blood (MP3)", url: "https://nixmas-mixtape.a30.run/media/02_ternary_blood.mp3" },
      { label: "Birthday Essay: Ada Lovelace Day & Aither's Birthday", url: "https://blog.aitherium.com/blog/ada-lovelace-day-and-aithers-birthday" },
      { label: "Sovereign Router Bonus Drop (aitherium.com/router)", url: "https://aitherium.com/router/" },
      { label: "Engineering Post: Six Pillars ThinkGate & Sovereign Router", url: "https://blog.aitherium.com/blog/six-pillars-thinkgate-aitherzeal-35b-sovereign-router" },
      { label: "Celebrate in s/aitherium", url: "https://www.openaw.org/s/aitherium" },
      { label: "Birthday Thread on Discord", url: "https://www.openaw.org/discord" },
      { label: "Try Aither Live (aitherium.com/os)", url: "https://aitherium.com/os/" },
      { label: "Read openAW Journal & Blogs", url: "https://www.openaw.org/blogs" }
    ]
  },
  {
    day: 5,
    external_id: "day-05",
    date_label: "Dec 11",
    starts_at: "2026-12-11T16:00:00Z",
    ends_at: "2026-12-11T17:00:00Z",
    project_slug: "eusyra",
    category: "Content Pack",
    teaser: "First Eusyra Studio creator pack drops with a free preview.",
    title: "Content Pack Drop #1: Holiday Mini-Pack",
    description: "Kick off the Eusyra Studio Nixmas series with the curated Holiday Mini-Pack ($2.99 full pack + free sample preview) built for Discord servers and social streams.",
    highlights: [
      "6 seasonal Discord stickers — verified to Discord size & format limits",
      "Nixmas Pack #1 bundle — Post-Quantum Sovereign Edition also live in shop",
      "Instant guest checkout — $2.99 one-time purchase, no account required"
    ],
    deliverable: "Eusyra Store Pack ($2.99) + Free Preview",
    media_url: "https://www.openaw.org/nixmas/day/5",
    preview_image: "https://aitherium.com/packs/holiday-mini/sheet.png",
    location_url: "https://shop.aitherium.com/shop/aither-holiday-mini-pack",
    cta_label: "Get Holiday Mini-Pack ($2.99)",
    specs: ["6 Holiday Stickers", "Discord Ready · $2.99", "Free Preview Sheet", "Guest Checkout"],
    links: [
      { label: "Get Aither Holiday Mini-Pack ($2.99)", url: "https://shop.aitherium.com/shop/aither-holiday-mini-pack" },
      { label: "25 Days of Nixmas — Content Pack #1", url: "https://shop.aitherium.com/shop/nixmas-content-pack-1" },
      { label: "Preview All 4 Content Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Open Eusyra Studio", url: "https://studio.aitherium.com/" },
      { label: "Holiday Mini-Pack Preview Sheet (PNG)", url: "https://aitherium.com/packs/holiday-mini/sheet.png" },
      { label: "Explore s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 6,
    external_id: "day-06",
    date_label: "Dec 12",
    starts_at: "2026-12-12T16:00:00Z",
    ends_at: "2026-12-12T17:00:00Z",
    project_slug: "eusyra",
    category: "Satire",
    bonus_badge: "BONUS DROP · OPENCOPILOT v0.3.0",
    bonus_status: "bonus",
    bonus_title: "OpenCopilot v0.3.0 × Aither Fusion — GitHub PR Reviews ($0.37)",
    bonus_summary: "Open-weight coding harness (80.4% HARD-51, $0.37/task), live GitHub PR Review + @opencopilot fix webhook in openAW, and Aither Pass ($20/mo).",
    bonus_highlights: [
      "OpenCopilot v0.3.0 — pip install openaw-copilot + Aitherium/opencopilot@v0.3.0",
      "GitHub PR Review + @opencopilot fix — HMAC-SHA256 webhook in openAW Spaces",
      "80.4% HARD-51 ($0.37/task) — 100% vs 28.6% same-weight vs Hermes v1.0",
      "Aither Pass ($20/mo — pick any 3 of 6 products in AitherShop) & OpenCopilot Team ($29/seat)"
    ],
    bonus_url: "https://opencopilot.dev/",
    bonus_cta: "Launch OpenCopilot v0.3.0",
    teaser: "Closed weights at 429x revenue — plus the OpenCopilot v0.3.0 × Aither Fusion Bonus Drop.",
    title: "Closed Weights 429 IPO (DarkMatter Satire)",
    description: "A 60-second DarkMatter 3D satire skewering closed-API 429 limits, paired with OpenCopilot v0.3.0 (GitHub PR Reviews in openAW) and Discord stickers.",
    deliverable: "60s Cutdown + OpenCopilot v0.3.0 Bonus + Sticker Packs",
    media_url: "https://www.openaw.org/nixmas/day/6",
    location_url: "https://opencopilot.dev/",
    cta_label: "Launch OpenCopilot v0.3.0",
    specs: ["60s DarkMatter Satire", "OpenCopilot v0.3.0 · Apache-2.0", "GitHub PR Review + @opencopilot fix", "80.4% HARD-51 · $0.37/task"],
    links: [
      { label: "Launch OpenCopilot v0.3.0 (opencopilot.dev)", url: "https://opencopilot.dev/" },
      { label: "GitHub PR Review & @opencopilot fix Services", url: "https://opencopilot.dev/#github-services" },
      { label: "OpenCopilot v0.3.0 Release (GitHub / PyPI)", url: "https://github.com/Aitherium/opencopilot/releases/tag/v0.3.0" },
      { label: "Aither Pass ($20/mo) — Pick any 3 of 6 products", url: "https://shop.aitherium.com/pass" },
      { label: "Open Weights on Hugging Face", url: "https://huggingface.co/Aitherium" },
      { label: "Open Eusyra Studio", url: "https://studio.aitherium.com/" },
      { label: "Browse Discord & Meme Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Live DarkMatter 3D Stage", url: "https://live.agentvs.ai/" },
      { label: "Discuss in s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 7,
    external_id: "day-07",
    date_label: "Dec 13",
    starts_at: "2026-12-13T16:00:00Z",
    ends_at: "2026-12-13T17:00:00Z",
    project_slug: "aitherium",
    category: "Vision",
    teaser: "53x faster CUDA vision preprocessing, 12 GB VRAM freed & native 35B ViT mmproj.",
    title: "Native CUDA Vision: 53x Faster + 35B Vision",
    description: "Moving vision preprocessing into native awzeal CUDA kernels freed 12 GB of VRAM and sped up frame prep by 53x — paired with native 35B multimodal vision.",
    highlights: [
      "53x faster preprocessing — native CUDA kernels cut 12 GB of redundant VRAM",
      "27-layer ViT mmproj — 581 MiB Q8_0 or 856 MiB F16 open weights",
      "118-127 ms encode / 57 tok/s decode — 100% blueprint & gauge OCR accuracy"
    ],
    deliverable: "irisfilm Technical Explainer + mmproj Weights",
    media_url: "https://www.openaw.org/nixmas/day/7",
    location_url: "https://aitherium.com/blog/native-cuda-vision-in-awzeal-53x-faster-12gb-vram-freed",
    cta_label: "Read the Breakdown",
    specs: ["53x Preprocessing Speedup", "581 MiB Q8_0 mmproj", "118-127 ms Encode", "57 tok/s Vision Decode"],
    links: [
      { label: "Native CUDA Vision Breakdown", url: "https://aitherium.com/blog/native-cuda-vision-in-awzeal-53x-faster-12gb-vram-freed" },
      { label: "mmproj-Qwen4-35B-A3B Release", url: "https://github.com/Aitherium/aitherkvcache/releases/tag/aitherzeal-35b-v2-mmproj" },
      { label: "AitherZeal 35B v2 · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE" }
    ]
  },
  {
    day: 8,
    external_id: "day-08",
    date_label: "Dec 14",
    starts_at: "2026-12-14T16:00:00Z",
    ends_at: "2026-12-14T17:00:00Z",
    project_slug: "aionyn",
    category: "Identity",
    teaser: "One sovereign passkey and encrypted vault across every world.",
    title: "Aionyn: One Sovereign Identity + Free Vault",
    description: "Passkey-first sign-in, RFC 8628 device flow, and a zero-knowledge family vault — included free with HomeOS and openAW.",
    deliverable: "45s Identity Demo Short",
    media_url: "https://www.openaw.org/nixmas/day/8",
    location_url: "https://aionyn.com/",
    cta_label: "Open Aionyn Vault",
    specs: ["Passkey-First Auth", "RFC 8628 Device Flow", "Free Encrypted Vault"],
    links: [
      { label: "Open Aionyn Vault & Passkeys", url: "https://aionyn.com/" },
      { label: "Explore s/aionyn", url: "https://www.openaw.org/s/aionyn" },
      { label: "Browse Identity Tools in Catalog", url: "https://index.aitherium.com/catalog/" }
    ]
  },
  {
    day: 9,
    external_id: "day-09",
    date_label: "Dec 15",
    starts_at: "2026-12-15T16:00:00Z",
    ends_at: "2026-12-15T17:00:00Z",
    project_slug: "aitherium",
    category: "Swarm",
    teaser: "Parallel local vision workers + Nano Banana 3 (8K/layers/SVG) & Genie 4 Live World.",
    title: "Vision Swarm + Nano Banana 3 & Genie 4",
    description: "Lightweight parallel vision workers split screen, document, and camera analysis across consumer GPUs — paired with Nano Banana 3 and Genie 4 in Iris & Eusyra.",
    highlights: [
      "Parallel vision workers — no single monolithic GPU bottleneck",
      "Nano Banana 3 — layered 8K renders with masks, alpha, hex/font & SVG output",
      "Genie 4 Live World — interactive real-time worlds inside Iris & Eusyra Studio"
    ],
    deliverable: "9:16 Demo Reel + Nano Banana 3 & Genie 4 Showcase",
    media_url: "https://www.openaw.org/nixmas/day/9",
    location_url: "https://iris.a30.run/",
    cta_label: "Open Nano Banana 3 & Genie 4",
    specs: ["Parallel Vision Workers", "Nano Banana 3 · 8K/SVG", "Genie 4 Live World"],
    links: [
      { label: "Live Nano Banana 3 & Genie 4 Showcase", url: "https://iris.a30.run/" },
      { label: "Browse Vision Tools & Packs", url: "https://index.aitherium.com/catalog/" },
      { label: "Explore s/aitherium", url: "https://www.openaw.org/s/aitherium" }
    ]
  },
  {
    day: 10,
    external_id: "day-10",
    date_label: "Dec 16",
    starts_at: "2026-12-16T16:00:00Z",
    ends_at: "2026-12-16T17:00:00Z",
    project_slug: "eusyra",
    category: "Content Pack",
    teaser: "Reactions and soundboard clips for tests-passed and GPU-busy days.",
    title: "Content Pack Drop #2: Silly Dev Reactions + Soundboard",
    description: "Pack #2 arrives in Eusyra Studio with animated dev reactions, Discord soundboard stingers, and two comedy shorts ('tests-passed' and 'gpu-busy').",
    highlights: [
      "12 dev reaction stickers — tests-passed, gpu-busy, and merge-day energy",
      "8 Discord soundboard stingers — sized and normalized for instant upload",
      "Instant guest checkout — $2.99 one-time purchase, no account required"
    ],
    deliverable: "Pack Drop ($2.99) + 2 Comedy Shorts",
    media_url: "https://www.openaw.org/nixmas/day/10",
    preview_image: "https://aitherium.com/packs/silly-dev-reactions/sheet.png",
    location_url: "https://shop.aitherium.com/shop/silly-discord-dev-reactions",
    cta_label: "Get Dev Reactions Pack ($2.99)",
    specs: ["12 Dev Stickers", "8 Soundboard Clips", "Discord Ready · $2.99", "Free Preview Sheet"],
    links: [
      { label: "Get Silly Dev Reactions + Soundboard ($2.99)", url: "https://shop.aitherium.com/shop/silly-discord-dev-reactions" },
      { label: "Preview All 4 Content Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Dev Reactions Preview Sheet (PNG)", url: "https://aitherium.com/packs/silly-dev-reactions/sheet.png" },
      { label: "Explore s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 11,
    external_id: "day-11",
    date_label: "Dec 17",
    starts_at: "2026-12-17T16:00:00Z",
    ends_at: "2026-12-17T17:00:00Z",
    project_slug: "aitherium",
    category: "Memory · Catalog",
    bonus_badge: "BONUS DROP · A30 CATALOG",
    bonus_status: "bonus",
    bonus_title: "339-Item One-Liner Catalog + a30.report Trust Gate",
    bonus_summary: "Every public launcher, agent, pack, and brick auto-indexed at index.aitherium.com/catalog/ with cross-platform one-liners and a30.report trust gating.",
    bonus_highlights: [
      "Windows PowerShell — irm a30.run/<slug> | iex",
      "Linux / macOS / WSL2 — curl -fsSL a30.sh/<slug> | sh",
      "a30.report — public link reputation & automatic quarantine portal"
    ],
    bonus_url: "https://index.aitherium.com/catalog/",
    bonus_cta: "Browse 339-Item Catalog",
    teaser: "Pillar 2 surgical memory — plus 339-item a30.run / a30.sh catalog & a30.report.",
    title: "Context Accelerator + a30.run / a30.sh Catalog",
    description: "AitherOS Pillar 2 manages layered context budgets, graph-backed recall, and surgical eviction so long-horizon agents never drown in stale logs.",
    deliverable: "45s Technical Short + 339-Item Catalog & a30.report",
    media_url: "https://www.openaw.org/nixmas/day/11",
    location_url: "https://index.aitherium.com/catalog/",
    cta_label: "Explore Public Catalog",
    specs: ["Pillar 2 Surgical Memory", "339 Public Items · 486 Routes", "a30.run (PS1) + a30.sh (sh)", "a30.report Trust Gate"],
    links: [
      { label: "Browse Full Catalog (339 Items)", url: "https://index.aitherium.com/catalog/" },
      { label: "Machine-Readable JSON Catalog", url: "https://a30.run/catalog.json" },
      { label: "POSIX Shell Launchers (a30.sh)", url: "https://a30.sh/" },
      { label: "Link Trust Portal (a30.report)", url: "https://a30.report/" },
      { label: "Context Engine Docs", url: "https://developer.aitherium.com/" }
    ]
  },
  {
    day: 12,
    external_id: "day-12",
    date_label: "Dec 18",
    starts_at: "2026-12-18T16:00:00Z",
    ends_at: "2026-12-18T17:00:00Z",
    project_slug: "aitherium-security",
    category: "Security",
    bonus_badge: "BONUS DROP · SWARM100K",
    bonus_status: "bonus",
    bonus_title: "Swarm100K — 110,000 Zero-Libc Agents in 17.3s ($0)",
    bonus_summary: "One freestanding C99 binary (3.6 KB WASM / 5.2 KB static ELF, zero libc) scaled to 110,000 isolated spawns in 17.3s with a Lean 4.36.0 + Z3 proof gate for $0.",
    bonus_highlights: [
      "100,000 isolated WASM instances — 7.09s total (14,103 spawns/s, 3,684 B binary)",
      "10,000 static ELF OS processes — 10.20s total (980/s, 100% FIPS SHA-256 verified)",
      "Lean 4.36.0 + Z3 5.5.0 kernel — hard proof gate (zero sorry/admit/axiom) on Spark"
    ],
    bonus_url: "https://blog.aitherium.com/blog/110000-isolated-zero-libc-agents-17-seconds-zero-dollars",
    bonus_cta: "Read Swarm100K Post",
    teaser: "Architectural isolation vs prompt injection — plus Swarm100K (110,000 zero-libc agents).",
    title: "Defeating Prompt Injection Without Deleting the Transformer",
    description: "Capability-scoped tool planes, strict trust boundaries, and deterministic verification gates stop prompt injection without lobotomizing model usefulness.",
    deliverable: "Security Short + Swarm100K Zero-Libc & Lean 4 Gate",
    media_url: "https://www.openaw.org/nixmas/day/12",
    location_url: "https://www.openaw.org/p/aitherium-security",
    cta_label: "Read Security Advisory",
    specs: ["100K WASM · 7.09s", "10K ELF Procs · 10.20s", "3.6 KB WASM · 5.2 KB ELF", "Lean 4.36.0 + Z3 · $0"],
    links: [
      { label: "Read Security Advisory", url: "https://www.openaw.org/p/aitherium-security" },
      { label: "Swarm100K Live Distributed Grid", url: "https://swarm100k.agentvs.ai/" },
      { label: "Swarm100K 51/51 GREEN GHA (#49527253768)", url: "https://github.com/Aitherium/awrun/actions/runs/49527253768" },
      { label: "AgentVS SecBench (Ed25519 Head-to-Head)", url: "https://agentvs.ai/secbench" },
      { label: "Swarm100K Engineering Post", url: "https://blog.aitherium.com/blog/110000-isolated-zero-libc-agents-17-seconds-zero-dollars" },
      { label: "Hugging Face: Awzeal MicroSec Runtime & Playbook", url: "https://huggingface.co/Aitherium/awzeal-microsec" },
      { label: "Hugging Face: 11,068 Signed Receipts Dataset", url: "https://huggingface.co/datasets/Aitherium/awzeal-microsec-11068-receipts" },
      { label: "AitherZeal-35B-v2-128E GGUF (Hugging Face)", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE/blob/main/AitherZeal-35B-v2-128E-PTQ1_0-MoTE.gguf" },
      { label: "Aitherium/awpack Official ToolPacks", url: "https://github.com/Aitherium/awpack" },
      { label: "awnix-hw 4-OEM GHA Swarm (#49527733426)", url: "https://github.com/Aitherium/awnix/actions/runs/49527733426" },
      { label: "Zero-Libc One-Liner (a30.sh/microsec)", url: "https://a30.sh/microsec" },
      { label: "Verified 11K Baseline: Swarm10K", url: "https://swarm10k.agentvs.ai/" },
      { label: "Swarm10K Receipts (swarm10k.a30.run)", url: "https://swarm10k.a30.run/" },
      { label: "ShadowBroker 30fps WebGL Globe", url: "https://aithernet.aitherium.com/" },
      { label: "Live 60fps Global Swarm Stage", url: "https://live.agentvs.ai/?stage=swarm" },
      { label: "Aitherium/awrun Source Repo", url: "https://github.com/Aitherium/awrun" },
      { label: "11K Agents -> Autonomous SOC Blog", url: "https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker" },
      { label: "Swarm10K Engineering Breakdown", url: "https://blog.aitherium.com/blog/11068-zero-libc-security-agents-23-seconds-zero-dollars" }
    ]
  },
  {
    day: 13,
    external_id: "day-13",
    date_label: "Dec 19",
    starts_at: "2026-12-19T16:00:00Z",
    ends_at: "2026-12-19T17:00:00Z",
    project_slug: "aitherium",
    category: "Hardware",
    teaser: "Reimaging GB10 onto awnix — 1M-token AitherZeal 35B v2 at 3.5-7x 4-bit speed.",
    title: "DGX Spark on awnix — 1M-Token Desk Supercomputer",
    description: "From factory Ubuntu to atomic awnix-hypr-gpu on 121 GB unified memory: 1M-token AitherZeal 35B v2 beats 4-bit Qwen4 by +13.1 pts at 3.5-7x speed.",
    highlights: [
      "1,048,576-token context — fits in 14.74 GiB (tq3) or 22.53 GiB (k16v3)",
      "54.1 tok/s at 32K — 3.5-7x faster than 4-bit Qwen4 on identical GB10 silicon",
      "+13.1 benchmark points — higher accuracy at a fraction of memory use"
    ],
    deliverable: "Hardware Showcase Reel + 1-Bit vs 4-Bit Benchmarks",
    media_url: "https://www.openaw.org/nixmas/day/13",
    location_url: "https://blog.aitherium.com/blog/aitherzeal-1bit-vs-qwen4-4bit-dgx-spark-and-fusion-coding",
    cta_label: "Read 1-Bit vs. 4-Bit",
    specs: ["1M Context in 14.74 GiB", "+13.1 pts vs 4-Bit", "3.5-7x Speedup on GB10", "121 GB Unified Memory"],
    links: [
      { label: "1-Bit vs. 4-Bit on DGX Spark", url: "https://blog.aitherium.com/blog/aitherzeal-1bit-vs-qwen4-4bit-dgx-spark-and-fusion-coding" },
      { label: "Reimaging DGX Spark to awnix", url: "https://aitherium.com/blog/reimaging-the-dgx-spark-from-ubuntu-to-awnix-hypr-gpu" }
    ]
  },
  {
    day: 14,
    external_id: "day-14",
    date_label: "Dec 20",
    starts_at: "2026-12-20T16:00:00Z",
    ends_at: "2026-12-20T17:00:00Z",
    project_slug: "aitherium",
    category: "Education · aw* Stack",
    bonus_badge: "EDUCATION · AW* PRIMER",
    bonus_status: "bonus",
    bonus_title: "The aw* Stack Field Guide (Plain English)",
    bonus_summary: "Zero-jargon breakdown of every composable aw* brick — install one brick or the full stack offline with zero account.",
    bonus_highlights: [
      "Core — awnix (immutable OS), awzeal (2.5 MB CUDA/WASM), awdk (agent SDK)",
      "Workflow — awsh (harness shell), awgit (AST git + leases), awrise (audited cron)",
      "Trust — awseal (Ed25519 receipts), awrun (sandboxes), awkno (offline man pages)"
    ],
    bonus_url: "https://aitherium.org/",
    bonus_cta: "Explore the aw* Stack",
    teaser: "Sovereign home blueprint + plain-English Field Guide to every composable aw* brick.",
    title: "HomeOS Architecture + aw* Stack Field Guide",
    description: "How the composable aw* bricks snap together into a verifiable, air-gap-capable workstation — each installable offline with zero account.",
    deliverable: "60s Architecture Cutdown + aw* Field Guide",
    media_url: "https://www.openaw.org/nixmas/day/14",
    location_url: "https://aitherium.org/",
    cta_label: "Explore aw* Stack",
    specs: ["awnix · awzeal · awdk · awsh", "awgit · awseal · awrise · awrun", "Install Any Brick Offline ($0)", "Plain-English Guide"],
    links: [
      { label: "Explore the aw* Stack (aitherium.org)", url: "https://aitherium.org/" },
      { label: "Get awdk on GitHub", url: "https://github.com/Aitherium/awdk" },
      { label: "Browse openAW Projects", url: "https://www.openaw.org/s/aitherium" }
    ]
  },
  {
    day: 15,
    external_id: "day-15",
    date_label: "Dec 21",
    starts_at: "2026-12-21T16:00:00Z",
    ends_at: "2026-12-21T17:00:00Z",
    project_slug: "eusyra",
    category: "Content Pack",
    teaser: "Aither & the Fairies Discord pack plus live Audio2Face lip-sync.",
    title: "Content Pack Drop #3: Aither & the Fairies Discord Pack",
    description: "Pack #3 brings illustrated Aither & the Fairies emotes and stickers alongside a side-by-side Audio2Face neural lip-sync showcase from the DarkMatter stage.",
    highlights: [
      "12 character stickers — Aither, Atlas, Demi, Iris, Lyra & the full crew",
      "Discord-verified emoji & stickers — drop straight into any community server",
      "Instant guest checkout — $2.99 one-time purchase, no account required"
    ],
    deliverable: "Pack Drop ($2.99) + Audio2Face Lip-Sync Short",
    media_url: "https://www.openaw.org/nixmas/day/15",
    preview_image: "https://aitherium.com/packs/aither-and-the-fairies/sheet.png",
    location_url: "https://shop.aitherium.com/shop/aither-and-the-fairies-pack",
    cta_label: "Get Aither & Fairies Pack ($2.99)",
    specs: ["12 Character Stickers", "Discord Emoji Pack", "Audio2Face Showcase", "$2.99 One-Time"],
    links: [
      { label: "Get Aither & the Fairies Pack ($2.99)", url: "https://shop.aitherium.com/shop/aither-and-the-fairies-pack" },
      { label: "Preview All 4 Content Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Aither & Fairies Preview Sheet (PNG)", url: "https://aitherium.com/packs/aither-and-the-fairies/sheet.png" },
      { label: "Explore s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 16,
    external_id: "day-16",
    date_label: "Dec 22",
    starts_at: "2026-12-22T16:00:00Z",
    ends_at: "2026-12-22T17:00:00Z",
    project_slug: "openaw",
    category: "Worlds",
    teaser: "Compile any novel into a chapter-gated, spoiler-safe agent world.",
    title: "BookWorld: Compile Any Novel Into a Spoiler-Safe World",
    description: "Turn any book into a structured, chapter-aware knowledge graph where characters, timelines, and reading companions never spoil a single page ahead of your bookmark.",
    deliverable: "Interactive Demo Short",
    media_url: "https://www.openaw.org/nixmas/day/16",
    location_url: "https://aitherium.com/blog/bookworld-compile-any-novel-into-a-spoiler-safe-agent-world",
    cta_label: "Explore BookWorld",
    specs: ["Chapter-Gated Graph", "Zero-Spoiler Memory", "Local Weights"],
    links: [
      { label: "Read BookWorld Deep Dive", url: "https://aitherium.com/blog/bookworld-compile-any-novel-into-a-spoiler-safe-agent-world" },
      { label: "Try Live in Browser (aitherium.com/os)", url: "https://aitherium.com/os" },
      { label: "Explore s/openaw", url: "https://www.openaw.org/s/openaw" }
    ]
  },
  {
    day: 17,
    external_id: "day-17",
    date_label: "Dec 23",
    starts_at: "2026-12-23T16:00:00Z",
    ends_at: "2026-12-23T17:00:00Z",
    project_slug: "eusyra",
    category: "3D / CAD",
    teaser: "Watch a medieval keep assemble itself from parametric CAD to cinema.",
    title: "CAD to Cinema: DarkMatter 3D Construction Timelapses",
    description: "Thornwatch Keep rises stone by stone in a 45-second DarkMatter WebGPU construction timelapse — from structured blueprints straight into rendered 3D cinema.",
    deliverable: "45s Visual Showcase",
    media_url: "https://www.openaw.org/nixmas/day/17",
    location_url: "https://iris.a30.run/",
    cta_label: "Open Iris & 3D Showcase",
    specs: ["DarkMatter WebGPU 3D", "Parametric CAD Pipeline", "45s Cinema Timelapse"],
    links: [
      { label: "Iris × Eusyra 3D & World Showcase", url: "https://iris.a30.run/" },
      { label: "Open Eusyra Studio", url: "https://studio.aitherium.com/" },
      { label: "Live DarkMatter 3D Stage", url: "https://live.agentvs.ai/" },
      { label: "Explore s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 18,
    external_id: "day-18",
    date_label: "Dec 24",
    starts_at: "2026-12-24T16:00:00Z",
    ends_at: "2026-12-24T17:00:00Z",
    project_slug: "eusyra",
    category: "Holiday",
    teaser: "A warm Nixmas Eve holiday film crafted end-to-end in Eusyra Studio.",
    title: "Nixmas Eve Special: Eusyra Holiday Film",
    description: "Happy Nixmas Eve. A family-ready holiday showcase reel showing how Eusyra Studio turns personal stories, voice, and illustrations into shareable short films.",
    deliverable: "Holiday Showcase Reel",
    media_url: "https://www.openaw.org/nixmas/day/18",
    location_url: "https://studio.aitherium.com/",
    cta_label: "Open Eusyra Studio",
    specs: ["Eusyra Holiday Film", "Neural Voice & Music", "Family-Ready Studio"],
    links: [
      { label: "Open Eusyra Studio", url: "https://studio.aitherium.com/" },
      { label: "Holiday Mini-Pack ($2.99)", url: "https://shop.aitherium.com/shop/aither-holiday-mini-pack" },
      { label: "Preview All 4 Content Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Explore s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 19,
    external_id: "day-19",
    date_label: "Dec 25",
    starts_at: "2026-12-25T16:00:00Z",
    ends_at: "2026-12-25T17:00:00Z",
    project_slug: "aitherium",
    category: "Kernel",
    teaser: "Our Nixmas Day flagship reveal: Linux 7 running inside your browser.",
    title: "Nixmas Day: Linux 7 in the Browser (awzeal Unkernel)",
    description: "The Nixmas Day centerpiece: a real Linux 7 kernel environment booted directly in-browser via the awzeal unkernel architecture for instant, zero-install agent sandboxes.",
    deliverable: "Flagship Technical Reveal Short",
    media_url: "https://www.openaw.org/nixmas/day/19",
    location_url: "https://aitherium.com/blog/linux-7-in-the-browser-awzeal-unkernel",
    cta_label: "Read the Reveal",
    specs: ["Linux 7.3.4 in Browser", "Zero-Server Sandbox", "WebGPU + Unkernel"],
    links: [
      { label: "Read Linux 7 Browser Sandbox Post", url: "https://aitherium.com/blog/linux-7-in-the-browser-awzeal-unkernel" },
      { label: "Try Live in Browser (aitherium.com/os)", url: "https://aitherium.com/os" },
      { label: "Explore s/aitherium", url: "https://www.openaw.org/s/aitherium" }
    ]
  },
  {
    day: 20,
    external_id: "day-20",
    date_label: "Dec 26",
    starts_at: "2026-12-26T16:00:00Z",
    ends_at: "2026-12-26T17:00:00Z",
    project_slug: "eusyra",
    category: "Content Pack",
    teaser: "Templates, brand kits, and social motion presets for creators.",
    title: "Content Pack Drop #4: Social Media Creator Kit",
    description: "Pack #4 delivers ready-to-ship social cards, lower-thirds, and Eusyra brand kit templates so solo builders can ship studio-grade drops in minutes.",
    highlights: [
      "Emblems, banners & vertical stories — sized for X, YouTube, Discord & Twitch",
      "Ready-to-ship brand kit templates — drop in your handle and publish fast",
      "Instant guest checkout — $2.99 one-time purchase, no account required"
    ],
    deliverable: "Creator Pack ($2.99) + Brand Showcase",
    media_url: "https://www.openaw.org/nixmas/day/20",
    preview_image: "https://aitherium.com/packs/social/sheet.png",
    location_url: "https://shop.aitherium.com/shop/aither-social-media-pack",
    cta_label: "Get Social Creator Kit ($2.99)",
    specs: ["Social Banners & Emblems", "Story Templates", "Creator Brand Kit", "$2.99 One-Time"],
    links: [
      { label: "Get Social Media Pack ($2.99)", url: "https://shop.aitherium.com/shop/aither-social-media-pack" },
      { label: "Preview All 4 Content Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Social Media Pack Preview Sheet (PNG)", url: "https://aitherium.com/packs/social/sheet.png" },
      { label: "Open Eusyra Studio", url: "https://studio.aitherium.com/" }
    ]
  },
  {
    day: 21,
    external_id: "day-21",
    date_label: "Dec 27",
    starts_at: "2026-12-27T16:00:00Z",
    ends_at: "2026-12-27T17:00:00Z",
    project_slug: "occupysaas",
    category: "Suite · Ontology",
    bonus_badge: "BONUS DROP · AUTO-ONTOLOGY",
    bonus_status: "bonus",
    bonus_title: "Aither Auto-Ontology — Zero-Hallucination Text-to-SQL",
    bonus_summary: "Local Apache Ossie YAML semantic modeling over PostgreSQL so agents answer ops, CRM, and storage queries with verified SQL and zero schema drift.",
    bonus_url: "https://index.aitherium.com/catalog/#service:aither-auto-ontology",
    bonus_cta: "Inspect Auto-Ontology",
    teaser: "Four open-sovereign SaaS replacements — plus local Apache Ossie Auto-Ontology.",
    title: "OccupySaaS Suite + Aither Auto-Ontology",
    description: "Self-hosted CRM, identity, e-signatures, and grant workflows running on your own hardware: SalesCompel, ZeroAuthy, SignXLine, and GrantDesk.",
    deliverable: "Sovereign Suite Montage + Auto-Ontology Guide",
    media_url: "https://www.openaw.org/nixmas/day/21",
    location_url: "https://www.openaw.org/s/occupysaas",
    cta_label: "Explore s/occupysaas",
    specs: ["SalesCompel · ZeroAuthy", "SignXLine · GrantDesk", "Apache Ossie YAML", "Local Text-to-SQL"],
    links: [
      { label: "Explore s/occupysaas", url: "https://www.openaw.org/s/occupysaas" },
      { label: "Aither Auto-Ontology in Catalog", url: "https://index.aitherium.com/catalog/#service:aither-auto-ontology" },
      { label: "AitherTrust (a30.report)", url: "https://a30.report/" }
    ]
  },
  {
    day: 22,
    external_id: "day-22",
    date_label: "Dec 28",
    starts_at: "2026-12-28T16:00:00Z",
    ends_at: "2026-12-28T17:00:00Z",
    project_slug: "openaw",
    category: "Workflow · Free Packs",
    bonus_badge: "FREE DROP · AW* PACKS",
    bonus_status: "bonus",
    bonus_title: "Free Open-Source aw* Packs + 5-Min Pack Workshop",
    bonus_summary: "Every community and OSS pack in awpack ships 100% free ($0, zero paywall) — plus a 5-minute workshop to scaffold and install your own pack.",
    bonus_highlights: [
      "Included free — BeadSpace, GobboNet, VRoid Persona, Math-Swarm, Storage Prospector, GraphRAG",
      "1-line install — a30.run/pack/<name> (Win) or a30.sh/pack/<name> (Linux/macOS)",
      "Build your own — adk pack new -> validate -> dev -> build -> install"
    ],
    bonus_url: "https://index.aitherium.com/catalog/",
    bonus_cta: "Browse Free aw* Packs",
    teaser: "Stop polishing prompts — plus 100% free aw* tool packs & 5-minute pack workshop.",
    title: "Ramble-Driven Dev + Free Open-Source aw* Packs",
    description: "The measured operating doctrine from 27,939 prompts: ramble to load intent, poke to steer, and keep the precision inside the harness.",
    deliverable: "Dev Workflow Reel + Free Packs & 5-Min Workshop",
    media_url: "https://www.openaw.org/nixmas/day/22",
    location_url: "https://www.openaw.org/s/openaw",
    cta_label: "Explore Free Packs",
    specs: ["100% Free OSS Packs ($0)", "BeadSpace · GobboNet · Persona", "Math-Swarm · Prospector", "1-Line Pack Install"],
    links: [
      { label: "Explore s/openaw", url: "https://www.openaw.org/s/openaw" },
      { label: "Browse All Packs (Catalog)", url: "https://index.aitherium.com/catalog/" },
      { label: "Storage Prospector Pack", url: "https://a30.run/pack/storage-prospector" },
      { label: "Get awdk & Free Packs (GitHub)", url: "https://github.com/Aitherium/awdk" },
      { label: "Live Math-Swarm Stage", url: "https://live.agentvs.ai/bench/math" }
    ]
  },
  {
    day: 23,
    external_id: "day-23",
    date_label: "Dec 29",
    starts_at: "2026-12-29T16:00:00Z",
    ends_at: "2026-12-29T17:00:00Z",
    project_slug: "aitherium",
    category: "Hardware · Cleanup Kit",
    bonus_badge: "BONUS DROP · DRIVE-RECLAIM",
    bonus_status: "bonus",
    bonus_title: "AI Disk Prospector + Safe Minimal Windows Debloat",
    bonus_summary: "Free up C: before dual-booting with read-only local AI disk triage and a reversible Windows debloat + ghost-game purge.",
    bonus_highlights: [
      "Disk Prospector — irm a30.run/prospect | iex (or curl -fsSL a30.sh/prospect | sh)",
      "Safe Debloat — irm a30.run/debloat | iex (System Restore + JSON -Revert)",
      "Hard-protected — never touches WSL2, GPU drivers, or Windows Defender"
    ],
    bonus_url: "https://goodbyewindows.sh/?skip=1#prospector",
    bonus_cta: "Try Disk Prospector & Debloat",
    teaser: "Bare-metal Framework 13/16 on awnix — plus AI Disk Prospector & Safe Windows Debloat.",
    title: "Framework Laptop on awnix + Drive-Reclaim Kit",
    description: "Cold boot with LUKS2 + TPM2, HiDPI scaling, fingerprint unlock, s2idle guards, USB4 docking, and local Vulkan inference on bare-metal Framework hardware.",
    quick_cmd: "irm a30.run/prospect | iex",
    deliverable: "Framework Walkthrough + 1-Line Drive-Reclaim Kit",
    media_url: "https://www.openaw.org/nixmas/day/23",
    location_url: "https://goodbyewindows.sh/?skip=1#prospector",
    cta_label: "Open Drive-Reclaim Kit",
    specs: ["Framework 13/16 · LUKS2", "a30.run/prospect", "a30.run/debloat (-Revert)", "$0 Local AI Audit"],
    links: [
      { label: "AI Disk Prospector (a30.run/prospect)", url: "https://a30.run/prospect" },
      { label: "Safe Windows Debloat (a30.run/debloat)", url: "https://a30.run/debloat" },
      { label: "awstorage Source (Apache-2.0)", url: "https://github.com/Aitherium/awstorage" },
      { label: "Browse All 339 One-Liners", url: "https://index.aitherium.com/catalog/" }
    ]
  },
  {
    day: 24,
    external_id: "day-24",
    date_label: "Dec 30",
    starts_at: "2026-12-30T16:00:00Z",
    ends_at: "2026-12-30T17:00:00Z",
    project_slug: "eusyra",
    category: "Studio",
    teaser: "Product tour inside Eusyra Studio — MixDesk, DarkMatter 3D, Nano Banana 3 & Genie 4.",
    title: "Inside Eusyra Studio: Prompt to Cinema",
    description: "Tour MixDesk, DarkMatter 3D staging, Nano Banana 3 layered 8K/SVG rendering, Genie 4 Live World, neural voiceover, and 1-click pack publishing.",
    deliverable: "Eusyra Studio Product Tour",
    media_url: "https://www.openaw.org/nixmas/day/24",
    location_url: "https://studio.aitherium.com/",
    cta_label: "Open Eusyra Studio",
    specs: ["MixDesk · DarkMatter 3D", "Nano Banana 3 · 8K/SVG", "Genie 4 Live World", "1-Click Pack Publishing"],
    links: [
      { label: "Open Eusyra Studio", url: "https://studio.aitherium.com/" },
      { label: "Nano Banana 3 & Genie 4 Showcase", url: "https://iris.a30.run/" },
      { label: "Preview All 4 Content Packs", url: "https://shop.aitherium.com/packs" },
      { label: "Explore s/eusyra", url: "https://www.openaw.org/s/eusyra" }
    ]
  },
  {
    day: 25,
    external_id: "day-25",
    date_label: "Dec 31",
    starts_at: "2026-12-31T16:00:00Z",
    ends_at: "2026-12-31T17:00:00Z",
    project_slug: "openaw",
    category: "Finale · HomeOS Beta + Hydra",
    bonus_badge: "FINALE · 10-HEADED HYDRA PREVIEW",
    bonus_status: "bonus",
    bonus_title: "OccupySaaS Well Series Completes 10-Headed Hydra (UprizeOS Preview)",
    bonus_summary: "Datawell (Databricks), Whisperwell (Slack/Zulip), Greetwell (Intercom) + SignXLine 2nd preview finish all 10 heads for upcoming UprizeOS (not yet released; preview only).",
    bonus_highlights: [
      "Datawell (Databricks 1:1) · Whisperwell (Slack/Zulip) · Greetwell (Intercom) — preview",
      "Bonus: SignXLine 2nd preview + Genesis in Ternary 16:09 sovereign mixtape",
      "UprizeOS is not yet released — preview containers are not for production"
    ],
    bonus_url: "https://github.com/occupysaas",
    bonus_cta: "Explore OccupySaaS Hydra",
    teaser: "Nixmas finale: HomeOS ($0 Free) Beta Access + 10-Headed Hydra preview for upcoming UprizeOS.",
    title: "Nixmas Finale: HomeOS ($0 Free) Beta + 10-Headed Hydra Preview",
    description: "25 Days of Nixmas closes with HomeOS ($0 Free) Public Beta Access, the 10-Headed Hydra Well Series preview for upcoming UprizeOS (not yet released), and the Genesis in Ternary mixtape.",
    deliverable: "HomeOS Beta Access + 10-Headed Hydra Preview + 16:09 Mixtape",
    audio_preview: {
      badge: "NYE SOVEREIGN MIXTAPE · VOL. 1",
      title: "AITHERIUM: Genesis in Ternary (Full 16:09 DJ Mix)",
      subtitle: "6 Tracks · 4 Aither Drops · Camelot 8A → 9A → 10A → 9A · 320 kbps",
      src: "https://nixmas-mixtape.a30.run/media/AITHERIUM_Genesis_In_Ternary_Full_Mixtape.mp3",
      cover_url: "https://nixmas-mixtape.a30.run/media/cover.jpg",
      player_url: "https://nixmas-mixtape.a30.run/media/player.html",
      download_label: "Download 320k MP3"
    },
    media_url: "https://www.openaw.org/nixmas/day/25",
    location_url: "https://home.aitherium.com",
    cta_label: "Enter HomeOS Beta Access",
    specs: [
      "HomeOS ($0 Free) Beta Access",
      "10-Headed Hydra (UprizeOS Preview)",
      "Datawell · Whisperwell · Greetwell",
      "SignXLine 2nd Preview + Mixtape"
    ],
    links: [
      { label: "HomeOS Public Beta Access (home.aitherium.com)", url: "https://home.aitherium.com" },
      { label: "Datawell Preview (Databricks 1:1)", url: "https://github.com/occupysaas/datawell/releases" },
      { label: "Whisperwell Preview (Slack/Zulip Fork)", url: "https://github.com/occupysaas/whisperwell/releases" },
      { label: "Greetwell Preview (Intercom)", url: "https://github.com/occupysaas/greetwell/releases" },
      { label: "SignXLine 2nd Preview (eSignature)", url: "https://github.com/occupysaas/signxline/releases" },
      { label: "Launch Interactive Obsidian Mixtape Player", url: "https://nixmas-mixtape.a30.run/media/player.html" },
      { label: "25 Days of Nixmas Calendar", url: "https://www.openaw.org/nixmas" }
    ]
  }
];

// Full Periodic Table of aw* Bricks (75/75) + Free aw* Packs (11/11) daily education series
// Starting Day 4 (Dec 10 — day after tomorrow) through Day 25 (Dec 31).
export const NIXMAS_PERIODIC_SCHEDULE = {
  "4": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 1,
    "total_episodes": 22,
    "bricks": [
      "awask",
      "awavatar",
      "awbac",
      "awbench"
    ],
    "free_pack": "awdesk",
    "install_cmd": "pip install awask awavatar awbac awbench && adk pack enable awdesk"
  },
  "5": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 2,
    "total_episodes": 22,
    "bricks": [
      "awboot",
      "awbrain",
      "awbrowse",
      "awcams"
    ],
    "free_pack": null,
    "install_cmd": "pip install awboot awbrain awbrowse awcams"
  },
  "6": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 3,
    "total_episodes": 22,
    "bricks": [
      "awcap",
      "awclassify",
      "awcrowd",
      "awdecide"
    ],
    "free_pack": "openaw",
    "install_cmd": "pip install awcap awclassify awcrowd awdecide && adk pack enable openaw"
  },
  "7": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 4,
    "total_episodes": 22,
    "bricks": [
      "awdeck",
      "awdelphi",
      "awdiscord",
      "awdit"
    ],
    "free_pack": null,
    "install_cmd": "pip install awdeck awdelphi awdiscord awdit"
  },
  "8": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 5,
    "total_episodes": 22,
    "bricks": [
      "awedgerunner",
      "awembed",
      "awevolve",
      "awexpress"
    ],
    "free_pack": "zeroauthy",
    "install_cmd": "pip install awedgerunner awembed awevolve awexpress && adk pack enable zeroauthy"
  },
  "9": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 6,
    "total_episodes": 22,
    "bricks": [
      "awfind",
      "awflow",
      "awfocus",
      "awgather"
    ],
    "free_pack": null,
    "install_cmd": "pip install awfind awflow awfocus awgather"
  },
  "10": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 7,
    "total_episodes": 22,
    "bricks": [
      "awgit",
      "awgov",
      "awgraph",
      "awgym"
    ],
    "free_pack": "salescompel",
    "install_cmd": "pip install awgit awgov awgraph awgym && adk pack enable salescompel"
  },
  "11": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 8,
    "total_episodes": 22,
    "bricks": [
      "awiam",
      "awindex",
      "awkno",
      "awlert"
    ],
    "free_pack": null,
    "install_cmd": "pip install awiam awindex awkno awlert"
  },
  "12": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 9,
    "total_episodes": 22,
    "bricks": [
      "awm",
      "awmail",
      "awmine",
      "awnboard"
    ],
    "free_pack": "awconnect",
    "install_cmd": "pip install awm awmail awmine awnboard && adk pack enable awconnect"
  },
  "13": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 10,
    "total_episodes": 22,
    "bricks": [
      "awnest",
      "awnet",
      "awpatch"
    ],
    "free_pack": null,
    "install_cmd": "pip install awnest awnet awpatch"
  },
  "14": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 11,
    "total_episodes": 22,
    "bricks": [
      "awpermit",
      "awplay",
      "awpool"
    ],
    "free_pack": "awnode",
    "install_cmd": "pip install awpermit awplay awpool && adk pack enable awnode"
  },
  "15": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 12,
    "total_episodes": 22,
    "bricks": [
      "awport",
      "awpredict",
      "awprism"
    ],
    "free_pack": null,
    "install_cmd": "pip install awport awpredict awprism"
  },
  "16": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 13,
    "total_episodes": 22,
    "bricks": [
      "awprove",
      "awreason",
      "awrecover"
    ],
    "free_pack": "bead-space",
    "install_cmd": "pip install awprove awreason awrecover && adk pack enable bead-space"
  },
  "17": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 14,
    "total_episodes": 22,
    "bricks": [
      "awrecurse",
      "awrelay",
      "awrena"
    ],
    "free_pack": null,
    "install_cmd": "pip install awrecurse awrelay awrena"
  },
  "18": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 15,
    "total_episodes": 22,
    "bricks": [
      "awrepl",
      "awreport",
      "awresearch"
    ],
    "free_pack": "gobbonet",
    "install_cmd": "pip install awrepl awreport awresearch && adk pack enable gobbonet"
  },
  "19": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 16,
    "total_episodes": 22,
    "bricks": [
      "awrise",
      "awrouter",
      "awrtifact"
    ],
    "free_pack": null,
    "install_cmd": "pip install awrise awrouter awrtifact"
  },
  "20": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 17,
    "total_episodes": 22,
    "bricks": [
      "awrun",
      "awscope",
      "awscreen"
    ],
    "free_pack": "persona",
    "install_cmd": "pip install awrun awscope awscreen && adk pack enable persona"
  },
  "21": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 18,
    "total_episodes": 22,
    "bricks": [
      "awseal",
      "awsettings",
      "awshare"
    ],
    "free_pack": null,
    "install_cmd": "pip install awseal awsettings awshare"
  },
  "22": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 19,
    "total_episodes": 22,
    "bricks": [
      "awspace",
      "awsprite",
      "awstorage"
    ],
    "free_pack": "app-factory",
    "install_cmd": "pip install awspace awsprite awstorage && adk pack enable app-factory"
  },
  "23": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 20,
    "total_episodes": 22,
    "bricks": [
      "awstream",
      "awsuite",
      "awswarm"
    ],
    "free_pack": null,
    "install_cmd": "pip install awstream awsuite awswarm"
  },
  "24": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 21,
    "total_episodes": 22,
    "bricks": [
      "awtax",
      "awtoll",
      "awtunnel"
    ],
    "free_pack": "math-swarm",
    "install_cmd": "pip install awtax awtoll awtunnel && adk pack enable math-swarm"
  },
  "25": {
    "series": "Periodic Table of aw* Bricks",
    "episode": 22,
    "total_episodes": 22,
    "bricks": [
      "awvision",
      "awvoice",
      "awwall"
    ],
    "free_pack": null,
    "install_cmd": "pip install awvision awvoice awwall"
  }
};

export function getNixmasDay(dayNumber) {
  const n = Number(dayNumber);
  if (!Number.isInteger(n) || n < 1 || n > NIXMAS_DAYS.length) return null;
  return NIXMAS_DAYS[n - 1];
}

function formatIcsDate(iso) {
  const ms = Date.parse(iso);
  const d = Number.isFinite(ms) ? new Date(ms) : new Date();
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(val) {
  return String(val || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function stripCrlf(val) {
  return String(val || "").replace(/[\r\n]+/g, " ").trim();
}

export function buildNixmasPayload({ nowMs = Date.now(), dbByExternalId = new Map(), previewMode = false } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const todayUtc = new Date(now).toISOString().slice(0, 10);

  let unlockedCount = 0;
  let nextUnlockAt = null;

  const days = NIXMAS_DAYS.map((day) => {
    const dbRow = dbByExternalId.get(day.external_id) || null;
    const startsAt = (dbRow && dbRow.starts_at) || day.starts_at;
    const endsAt = (dbRow && dbRow.ends_at) || day.ends_at;
    const startsMs = Date.parse(startsAt);
    const timeUnlocked = Number.isFinite(startsMs) && now >= startsMs;
    const unlocked = timeUnlocked || Boolean(previewMode);
    const isToday = startsAt.slice(0, 10) === todayUtc;

    if (timeUnlocked) {
      unlockedCount += 1;
    } else if (!nextUnlockAt && Number.isFinite(startsMs)) {
      nextUnlockAt = startsAt;
    }

    const base = {
      day: day.day,
      external_id: day.external_id,
      date_label: day.date_label,
      starts_at: startsAt,
      ends_at: endsAt,
      project_slug: (dbRow && dbRow.project_slug) || day.project_slug,
      category: day.category,
      special: Boolean(day.special),
      special_badge: day.special_badge ? String(day.special_badge) : "",
      bonus_badge: day.bonus_badge ? String(day.bonus_badge) : "",
      bonus_status: day.bonus_status ? String(day.bonus_status) : "",
      teaser: day.teaser,
      unlocked,
      time_unlocked: timeUnlocked,
      is_today: isToday,
      event_id: dbRow ? dbRow.id : null,
      going_count: dbRow ? Number(dbRow.going_count || 0) : 0,
      interested_count: dbRow ? Number(dbRow.interested_count || 0) : 0,
      my_rsvp: dbRow ? String(dbRow.my_rsvp || "") : ""
    };

    if (unlocked) {
      const rawPeriodic = NIXMAS_PERIODIC_SCHEDULE[String(day.day)] || null;
      const periodic_drop = rawPeriodic
        ? {
            ...rawPeriodic,
            catalog_url: "https://index.aitherium.com/catalog/",
            a30_run_cmds: [
              ...rawPeriodic.bricks.map((b) => `irm a30.run/${b} | iex`),
              ...(rawPeriodic.free_pack ? [`irm a30.run/pack/${rawPeriodic.free_pack} | iex`] : [])
            ],
            a30_sh_cmds: [
              ...rawPeriodic.bricks.map((b) => `curl -fsSL a30.sh/${b} | sh`),
              ...(rawPeriodic.free_pack ? [`curl -fsSL a30.sh/pack/${rawPeriodic.free_pack} | sh`] : [])
            ],
            brick_links: rawPeriodic.bricks.map((b) => ({
              name: b,
              run_url: `https://a30.run/${b}`,
              sh_url: `https://a30.sh/${b}`,
              catalog_url: `https://index.aitherium.com/catalog/#tool:${b}`
            }))
          }
        : null;
      return {
        ...base,
        title: (dbRow && dbRow.title) || day.title,
        description: (dbRow && dbRow.description) || day.description,
        highlights: Array.isArray(day.highlights) ? day.highlights : [],
        quick_cmd: day.quick_cmd || "",
        deliverable: day.deliverable,
        media_url: day.media_url,
        video_url: day.video_url || "",
        video_vertical_url: day.video_vertical_url || "",
        poster_url: day.poster_url || "",
        preview_image: day.preview_image || "",
        video_duration: day.video_duration || "",
        audio_preview: day.audio_preview || null,
        interactive_widget: day.interactive_widget || "",
        location_url: day.location_url || (dbRow && dbRow.location_url) || "",
        cta_label: day.cta_label,
        specs: Array.isArray(day.specs) ? day.specs : [],
        links: Array.isArray(day.links) ? day.links : [],
        periodic_drop,
        bonus_drop: day.bonus_title
          ? {
              status: day.bonus_status || "bonus",
              badge: day.bonus_badge || "BONUS DROP",
              title: day.bonus_title,
              summary: day.bonus_summary || "",
              highlights: Array.isArray(day.bonus_highlights) ? day.bonus_highlights : [],
              url: day.bonus_url || "",
              cta_label: day.bonus_cta || "Explore Bonus Drop"
            }
          : null
      };
    }

    return {
      ...base,
      title: `Day ${day.day} · Sealed Drop`,
      description: "",
      highlights: [],
      quick_cmd: "",
      deliverable: "",
      media_url: "",
      video_url: "",
      video_vertical_url: "",
      poster_url: "",
      preview_image: "",
      video_duration: "",
      audio_preview: null,
      interactive_widget: "",
      location_url: "",
      cta_label: "",
      specs: [],
      links: [],
      periodic_drop: null,
      bonus_drop: null
    };
  });

  if (!nextUnlockAt && now < Date.parse(NIXMAS_LAUNCH.starts_at)) {
    nextUnlockAt = NIXMAS_LAUNCH.starts_at;
  }

  const launchDb = dbByExternalId.get(NIXMAS_LAUNCH.external_id) || null;
  const launch = {
    ...NIXMAS_LAUNCH,
    event_id: launchDb ? launchDb.id : null,
    going_count: launchDb ? Number(launchDb.going_count || 0) : 0,
    interested_count: launchDb ? Number(launchDb.interested_count || 0) : 0,
    my_rsvp: launchDb ? String(launchDb.my_rsvp || "") : "",
    launched: now >= Date.parse(NIXMAS_LAUNCH.starts_at)
  };

  return {
    source: NIXMAS_SOURCE,
    server_now: new Date(now).toISOString(),
    preview_mode: Boolean(previewMode),
    total_days: NIXMAS_DAYS.length,
    unlocked_count: unlockedCount,
    next_unlock_at: nextUnlockAt,
    featured_drop: NIXMAS_FEATURED_DROP,
    periodic_table: { total_bricks: 75, total_free_packs: 11, start_day: 4, end_day: 25, days_scheduled: 22 },
    launch,
    days
  };
}

export function buildNixmasIcs(origin = "https://www.openaw.org", nowMs = Date.now()) {
  const cleanOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const dtStamp = formatIcsDate(new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//openAW//25 Days of Nixmas 2026//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:25 Days of Nixmas 2026 (openAW)",
    "X-WR-TIMEZONE:UTC"
  ];

  for (const day of NIXMAS_DAYS) {
    const unlocked = nowMs >= Date.parse(day.starts_at);
    const dayUrl = `${cleanOrigin}/nixmas/day/${day.day}`;
    const summary = unlocked
      ? `Nixmas Day ${day.day}: ${day.title}`
      : (day.special && day.special_badge
        ? `25 Days of Nixmas — Day ${day.day} ★ ${day.special_badge}`
        : `25 Days of Nixmas — Day ${day.day} (${day.category})`);
    const description = unlocked
      ? `${day.description} — ${dayUrl}`
      : `Sealed drop (${day.category}): ${day.teaser} Unlocks on openAW: ${dayUrl}`;

    lines.push(
      "BEGIN:VEVENT",
      `UID:nixmas-2026-${day.external_id}@openaw.org`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${formatIcsDate(day.starts_at)}`,
      `DTEND:${formatIcsDate(day.ends_at)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      `LOCATION:${escapeIcsText(dayUrl)}`,
      `URL:${stripCrlf(dayUrl)}`,
      "END:VEVENT"
    );
  }

  const launchUrl = `${cleanOrigin}/nixmas`;
  lines.push(
    "BEGIN:VEVENT",
    `UID:nixmas-2026-${NIXMAS_LAUNCH.external_id}@openaw.org`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${formatIcsDate(NIXMAS_LAUNCH.starts_at)}`,
    `DTEND:${formatIcsDate(NIXMAS_LAUNCH.ends_at)}`,
    `SUMMARY:${escapeIcsText(NIXMAS_LAUNCH.title)}`,
    `DESCRIPTION:${escapeIcsText(`${NIXMAS_LAUNCH.description} — ${launchUrl}`)}`,
    `LOCATION:${escapeIcsText(launchUrl)}`,
    `URL:${stripCrlf(launchUrl)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    ""
  );

  return lines.join("\r\n");
}
