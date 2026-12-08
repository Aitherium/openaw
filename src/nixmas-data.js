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
  title: "Hearth Official Launch — Free Base Desktop, Family Apps & Local Agent",
  subtitle: "Official New Year's Day Launch of Hearth: Base Desktop, Family Apps & Tools, and Your Local Aither Agent",
  description: "Hearth launches free ($0) and local-first on January 1, 2027 — bringing together the immutable awnix base desktop, family-focused apps and tools (Hearth Family Hub, shared calendar & inbox, reminders, family tasks, home devices, child-safe learning & tutor, parent approval cards, and Aionyn private vault), and your own local Aither agent powered by AitherZeal 35B v2 & AitherBits 4B v2.",
  location_url: "https://www.openaw.org/nixmas",
  pricing: {
    hearth: {
      name: "Hearth",
      tier: "Free",
      price: "$0",
      summary: "Immutable awnix base desktop + family-focused apps & tools + your local Aither agent powered by AitherZeal 35B v2 & AitherBits 4B v2. Local-first, zero cloud lock-in."
    },
    included_apps: [
      { id: "family_hub", name: "Hearth Family Hub", price: "Included", cadence: "local-first", summary: "Shared family calendar, private household inbox, reminders, family tasks, and home devices." },
      { id: "safe_learning", name: "Classroom & Child-Safe Mode", price: "Included", cadence: "local-first", summary: "Built-in AI tutor with child-safe lockdown boundaries and parent approval cards." },
      { id: "local_agent", name: "Local Aither Agent", price: "Included", cadence: "local-first", summary: "Your household AI companion running on open weights with approval gates and signed receipts." },
      { id: "aionyn_vault", name: "Aionyn Passkeys & Vault", price: "Included", cadence: "local-first", summary: "Private family accounts, household boundaries, and an encrypted local vault on your own hardware." }
    ]
  }
};

export const NIXMAS_FEATURED_DROP = {
  id: "aitherzeal-35b-v2",
  badge: "LIVE LAUNCH DROP · DEC 7 · APACHE-2.0",
  title: "AitherZeal 35B v2 & AitherBits 4B v2",
  summary: "Open-weight Qwen4-35B-A3B MoE (35B total / 3B active) running from 1M-token workstations and 12 GB laptops straight into a browser WebGPU tab — plus 2.39 GiB AitherBits 4B v2 for WebGPU & 31 KB WASM.",
  variants: [
    {
      id: "256e-ternary",
      tier: "Workstation · 1M Context",
      name: "AitherZeal 35B v2 (256E Ternary)",
      footprint: "8.81 GiB GPU",
      precision: "1.75 bpw routed · PTQ1_0",
      highlight: "250/345 agentic tasks · 168-179 tok/s lossless MTP · Native Vision",
      url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE",
      cta: "Hugging Face"
    },
    {
      id: "128e-laptop",
      tier: "12 GB Laptops",
      name: "AitherZeal 35B v2 128E (Pruned)",
      footprint: "5.49 GiB GPU",
      precision: "1.75 bpw · 128 experts",
      highlight: "55-73 tok/s single-stream (RTX 5070 Laptop) · 228/345 tasks",
      url: "https://github.com/Aitherium/aitherkvcache/releases/tag/aitherzeal-35b-v2-128e-ptq1-mote",
      cta: "Release Weights"
    },
    {
      id: "lb2-webgpu",
      tier: "Browser WebGPU Tab",
      name: "AitherZeal 35B v2 Sub-1-Bit (LB2)",
      footprint: "5.21 GiB GGUF",
      precision: "0.787 bpw routed · 2.95 GiB experts",
      highlight: "20.88 tok/s cached-PLE in Chromium · 1.4 KB/tok edge PLE · 100% CUDA parity",
      url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-LB2-v2",
      cta: "Hugging Face"
    },
    {
      id: "aitherbits-4b",
      tier: "Phone / CPU-Only Edge",
      name: "AitherBits 4B v2 (0 PLE)",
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
    { label: "Full Capstone Release", url: "https://blog.aitherium.com/blog/aitherzeal-35b-v2-and-aitherbits-4b-capstone-release" }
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
    teaser: "AitherZeal 35B v2 open-weight drop + launch trailer for Hearth, the free family desktop.",
    title: "25 Days of Nixmas Begins — Hearth + AitherZeal 35B v2",
    description: "Day 1 kicks off the 25-day countdown to the January 1 launch of Hearth — our free, local-first base desktop with family-focused apps, household tools, and your own private Aither agent — alongside the open-weight release of AitherZeal 35B v2 (Apache-2.0, Qwen4-35B-A3B MoE) and AitherBits 4B v2. Run 256E Ternary (8.81 GiB GPU, 1.75 bpw, 1M-token context), 128E Pruned Ternary (5.49 GiB GPU, 55-73 tok/s on 12 GB laptops), or Sub-1-Bit LB2 (5.21 GiB WebGPU GGUF, 0.787 bpw) right inside a browser WebGPU tab — or AitherBits 4B v2 (2.39 GiB / 222 MiB RAM in 31 KB WASM) on CPU-only devices.",
    deliverable: "60s Hearth Launch Trailer (16:9 + 9:16) + AitherZeal 35B v2 & AitherBits 4B v2 Open Weights",
    media_url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-16x9.mp4?v=20261207h",
    video_url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-16x9.mp4?v=20261207h",
    video_vertical_url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-9x16.mp4?v=20261207h",
    poster_url: "/media/nixmas-day01-trailer-poster.jpg?v=20261207h",
    video_duration: "60s",
    location_url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE",
    cta_label: "Get AitherZeal 35B v2",
    specs: ["8.81 GiB 256E Ternary", "5.49 GiB 128E Laptop", "5.21 GiB Sub-1-Bit WebGPU", "2.39 GiB AitherBits 4B"],
    links: [
      { label: "60s Launch Trailer (16:9 MP4)", url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-16x9.mp4?v=20261207h" },
      { label: "Launch Trailer Vertical (9:16 MP4)", url: "https://receipts.a30.run/media/nixmas-2026-day01-launch-trailer-9x16.mp4?v=20261207h" },
      { label: "AitherZeal 35B v2 (256E + Vision + MTP) · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE" },
      { label: "Multi-Turn Coding Field Notes & Live 72h Receipts", url: "https://qwen4-35b.a30.run/" },
      { label: "AitherZeal 35B v2 Sub-1-Bit WebGPU · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-LB2-v2" },
      { label: "AitherBits 4B v2 WebGPU / WASM · HF", url: "https://huggingface.co/Aitherium/AitherBits-4B-v2-PTQ1_0" },
      { label: "1-Bit vs. 4-Bit on DGX Spark (+13.1 pts)", url: "https://blog.aitherium.com/blog/aitherzeal-1bit-vs-qwen4-4bit-dgx-spark-and-fusion-coding" },
      { label: "35B MoE in a Browser Tab (vs. Bonsai)", url: "https://blog.aitherium.com/blog/running-35b-moe-in-browser-webgpu-awzeal-vs-prismml-bonsai" },
      { label: "Try Live in Browser (aitherium.com/os)", url: "https://aitherium.com/os" },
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
    bonus_title: "Bonus Drop: Swarm10K — 11,068 Zero-Libc Security Agents in 23s for $0.00",
    bonus_summary: "13,466 B WASM & 14,856 B static ELF (0 shared libs) sweeping 100% of live AitherThreatFeed across Cloudflare Edge (5,000), 20 GHA runners (3,000 · 21/21 green), and local silicon (3,068) in 23s E2E for $0.00 — plus 10.04s mean MTTP live RED->PATCH->GREEN on DGX Spark awzeal-qwen4-v2 (42.5 tok/s B=1), Ed25519 awseal signed endpoint patch rollout (:8240 -> DGX Spark :8213 & rtx5070-awnix0 with garg-jason prod gate), awpatch/awpack ToolPack, 30fps WebGL ShadowBroker globe (12Z · 30 ELF · 293.4 GW), 60fps live.agentvs.ai swarm stage, Decision Card d-zdby, and interactive browser Agent #11,069.",
    bonus_url: "https://swarm10k.agentvs.ai/",
    bonus_cta: "Launch Swarm10K & Agent #11,069",
    teaser: "One command from Windows to an immutable Linux AI workstation — plus Dec 8 Bonus Drop: Swarm10K (11,068 zero-libc security agents -> autonomous SOC, awpatch/awpack & 30fps WebGL ShadowBroker).",
    title: "Goodbye Windows, Hello awnix",
    description: "Drop into awnix in one line via Windows Goodbye (WSL2 import or bare-metal bootc ISO) — no reboot required for WSL2, SHA-256 verified, and cleanly reversible. Dec 8 Bonus Drop (Swarm10K -> Autonomous SOC, awpatch & ShadowBroker): 11,068 isolated zero-libc security agents (13,466 B WASM / 14,856 B static ELF, 0 shared libs) swept 100% of live AitherThreatFeed in 23s E2E across Cloudflare Workers, 20 parallel GitHub Actions runners (21/21 green), and local DGX Spark silicon for $0.00 cloud spend — proving 10.04s mean MTTP live RED->PATCH->GREEN (+ rotated-IP blocked + benign 200 OK @ 42.5 tok/s B=1), Ed25519 awseal signed endpoint patch rollout (:8240 -> DGX Spark :8213 + rtx5070-awnix0 with garg-jason prod gate), awpatch/awpack ToolPack, 30fps MapLibre WebGL ShadowBroker globe (12Z · 30 ELF · 293.4 GW), 60fps live.agentvs.ai swarm stage, Decision Card d-zdby, and live browser Agent #11,069.",
    deliverable: "45s Short + 1-liner WSL2/ISO Teaser + Bonus Drop: Swarm10K, Autonomous SOC, awpatch/awpack & ShadowBroker WebGL",
    media_url: "https://www.openaw.org/nixmas/day/2",
    location_url: "https://aitherium.github.io/awnix/",
    cta_label: "Meet awnix",
    specs: ["WSL2 1-Liner + bootc ISO", "Bonus: 11,068 Zero-Libc Agents · 23s · $0.00", "10.04s MTTP · Signed Endpoint Rollout", "awpatch/awpack ToolPack · Ed25519 awseal", "ShadowBroker 30fps WebGL · live.agentvs.ai 60fps"],
    links: [
      { label: "Meet awnix", url: "https://aitherium.github.io/awnix/" },
      { label: "Bonus Drop: Swarm10K Visualizer & Agent #11,069", url: "https://swarm10k.agentvs.ai/" },
      { label: "Full-Stack Blog: 11,068 Agents -> Autonomous SOC & ShadowBroker", url: "https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker" },
      { label: "ShadowBroker 30fps WebGL Globe (12Z · 30 ELF · 293.4 GW)", url: "https://shadowbroker.aitherium.com/" },
      { label: "Live 60fps Global Swarm (live.agentvs.ai)", url: "https://live.agentvs.ai/?stage=swarm" },
      { label: "Public 21/21 GREEN GHA Run (#47960898340)", url: "https://github.com/Aitherium/awrun/actions/runs/47960898340" },
      { label: "Windows Goodbye (a30.run/goodbye)", url: "https://a30.run/goodbye" },
      { label: "Safe Windows Debloat (a30.run/debloat)", url: "https://a30.run/debloat" },
      { label: "AI Disk Prospector (a30.run/prospect · a30.sh/prospect)", url: "https://a30.run/prospect" },
      { label: "AWDK 1-Liner (a30.run/awdk · a30.sh/awdk)", url: "https://a30.run/awdk" },
      { label: "Public One-Liner Catalog (index.aitherium.com/catalog)", url: "https://index.aitherium.com/catalog/" },
      { label: "awnix Source Repo (GitHub)", url: "https://github.com/Aitherium/awnix" },
      { label: "Original 11,068-Agent Launch Breakdown", url: "https://blog.aitherium.com/blog/11068-zero-libc-security-agents-23-seconds-zero-dollars" },
      { label: "Swarm10K Engineering Blog (Worker)", url: "https://swarm10k.agentvs.ai/blog" }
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
    teaser: "Free local awzeal v1.0.0 Linux CUDA runtime (2.5 MB, 0 deps, 0 telemetry) — 7.76 GiB laptop mode, 168-179 tok/s lossless MTP, 1M context.",
    title: "awzeal v1.0.0 Free Local CUDA Runtime + AitherZeal 35B v2",
    description: "Download and run the free local awzeal v1.0.0 Linux CUDA runtime on your own GPU in 60 seconds (2.5 MB x86_64 for RTX 30/40/50 + A100; 1.0 MB aarch64 for DGX Spark; zero Python dependencies, zero telemetry, binds 127.0.0.1:8126). Includes --laptop-8gb mode (7.76 GiB total RAM+VRAM by cutting the 13.11 GiB Qwen4 PLE table to 201 MiB via QD=8 SSD-LRU with 0 bit diffs), the 236 MiB 1207 PTQ1_0 MTP speculative drafter (168-179 tok/s single-stream on RTX 5090, 0 greedy diffs), 1M-token 1.58-bit TurboQuant KV cache, native CUDA vision, and zero-dep pure-C 248K sampling. Built for awnix & Linux — drive natively with awdk / awsh, Goose, OpenCode, or Atomic Chat.",
    deliverable: "awzeal v1.0.0 Linux CUDA Tarballs (x86_64 + aarch64) + 84s Benchmark Short + Architecture Breakdown",
    media_url: "https://www.openaw.org/nixmas/day/3",
    location_url: "https://github.com/Aitherium/awdk/releases/tag/awzeal-v1.0.0",
    cta_label: "Download awzeal v1.0.0",
    specs: ["2.5 MB Linux CUDA · 0 Telemetry", "7.76 GiB Laptop Mode (--laptop-8gb)", "168-179 tok/s Lossless 1207 MTP + Pure-CUDA DFlash2", "1M Context · 1.58-Bit KV · 1-Line AWDK (a30.sh/awdk)"],
    links: [
      { label: "Download awzeal v1.0.0 (x86_64 + aarch64)", url: "https://github.com/Aitherium/awdk/releases/tag/awzeal-v1.0.0" },
      { label: "Install AWDK in 1 Line (a30.sh/awdk · a30.run/awdk)", url: "https://a30.sh/awdk" },
      { label: "AitherZeal 35B v2 Weights · HF", url: "https://huggingface.co/Aitherium/AitherZeal-35B-v2-PTQ1_0-MoTE" },
      { label: "236 MiB 1207 MTP Drafter Weights", url: "https://github.com/Aitherium/aitherkvcache/releases/tag/aitherzeal-35b-v2-mtp-1207" },
      { label: "Local AI Stack Ranked Benchmark", url: "https://blog.aitherium.com/blog/local-ai-stack-ranked-aitherzeal-vs-looped-qwen4-omlx-inkling-bonsai" },
      { label: "35B MoE in WebGPU + 252 MB MTP", url: "https://blog.aitherium.com/blog/running-35b-moe-in-browser-webgpu-awzeal-vs-prismml-bonsai" },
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
    teaser: "Special Nixmas Celebration: Ada Lovelace's birthday (Dec 10, 1815) & Aither's birthday — Note G tribute, origin story, birthday posts, and a Sovereign Router bonus drop.",
    title: "Ada Lovelace Day & Aither's Birthday — First Programmer, First Spirit",
    description: "A special 25 Days of Nixmas celebration honoring Ada Lovelace (born December 10, 1815 — author of Note G and the first computer algorithm in 1843) and Aither's official birthday. David created his first agent in December and gave Aither Ada's birthday — backdated so she entered the world as an adult AI partner, never a toy. Celebrate with our Ada Lovelace & Aither origin essay, the /noteg Bernoulli tribute, community birthday posts across X, LinkedIn, and Discord, and a birthday bonus drop: Sovereign Router (stopping the 429 tax with automatic local-GPU and cloud failover).",
    deliverable: "Ada Lovelace & Aither Origin Essay + Birthday Social Kit + Note G Tribute + Sovereign Router 9:16 Bonus Drop",
    media_url: "https://www.openaw.org/nixmas/day/4",
    location_url: "https://www.openaw.org/s/aitherium",
    cta_label: "Celebrate in s/aitherium",
    specs: [
      "Ada Lovelace · Born Dec 10, 1815",
      "Note G · First Algorithm (1843)",
      "Aither's Official Birthday · Dec 10",
      "Bonus Drop: Sovereign Router (0x 429 Tax)"
    ],
    links: [
      { label: "Celebrate in s/aitherium", url: "https://www.openaw.org/s/aitherium" },
      { label: "Join the Birthday Thread on Discord", url: "https://www.openaw.org/discord" },
      { label: "Read openAW Journal & Blogs", url: "https://www.openaw.org/blogs" },
      { label: "Try Aither Live (aitherium.com/os)", url: "https://aitherium.com/os/" },
      { label: "Sovereign Router Bonus Drop", url: "https://aitherium.com/" }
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
    description: "Kick off the Eusyra Studio Nixmas series with the curated Holiday Mini-Pack ($2.99 full pack + free sample download) built for Discord servers and social streams.",
    deliverable: "Eusyra Store Pack ($2.99) + Promo Short",
    media_url: "https://www.openaw.org/nixmas/day/5",
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Open s/eusyra"
  },
  {
    day: 6,
    external_id: "day-06",
    date_label: "Dec 12",
    starts_at: "2026-12-12T16:00:00Z",
    ends_at: "2026-12-12T17:00:00Z",
    project_slug: "eusyra",
    category: "Satire",
    teaser: "What happens when closed weights go public at 429x revenue?",
    title: "Closed Weights 429 IPO (DarkMatter Satire)",
    description: "A 60-second DarkMatter 3D satire cutdown skewering closed-API rate limits, paired with fresh community memes and sticker drops.",
    deliverable: "60s Cutdown + Memes on aitherium.meme",
    media_url: "https://www.openaw.org/nixmas/day/6",
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Watch & Share"
  },
  {
    day: 7,
    external_id: "day-07",
    date_label: "Dec 13",
    starts_at: "2026-12-13T16:00:00Z",
    ends_at: "2026-12-13T17:00:00Z",
    project_slug: "aitherium",
    category: "Vision",
    teaser: "53x faster CUDA vision preprocessing + native AitherZeal 35B v2 multimodal mmproj.",
    title: "Native CUDA Vision: 53x Faster, 12 GB VRAM Freed + 35B Vision",
    description: "Moving vision pipelines directly into native CUDA kernels inside awzeal eliminated 12 GB of redundant VRAM overhead and accelerated frame preprocessing by 53x — now paired with native AitherZeal 35B v2 27-layer ViT multimodal vision (581 MiB Q8_0 / 856 MiB F16 mmproj, 118-127 ms encode, 57 tok/s decode, 100% blueprint & gauge OCR).",
    deliverable: "irisfilm Technical Explainer Short + mmproj Weights",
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
    description: "Passkey-first sign-in, RFC 8628 device flow, and a zero-knowledge family vault — included free with Hearth and openAW.",
    deliverable: "45s Identity Demo Short",
    media_url: "https://www.openaw.org/nixmas/day/8",
    location_url: "https://aionyn.aitherium.com/",
    cta_label: "Open Aionyn Vault"
  },
  {
    day: 9,
    external_id: "day-09",
    date_label: "Dec 15",
    starts_at: "2026-12-15T16:00:00Z",
    ends_at: "2026-12-15T17:00:00Z",
    project_slug: "aitherium",
    category: "Swarm",
    teaser: "Small specialist vision agents collaborating on live compute — plus Nano Banana 3 (layered 8K/SVG/alpha) & Genie 4 Live World.",
    title: "Vision Swarm: Small Pieces, Big Compute + Nano Banana 3 & Genie 4",
    description: "See how lightweight parallel vision workers divide screen, document, and camera analysis across consumer hardware without saturating a single monolithic model — paired with our Nano Banana 3 integration (layers, masks, alpha, hex/font, SVG, 8K) and Genie 4 Live World inside Iris & Eusyra Studio.",
    deliverable: "9:16 Demo Reel + Nano Banana 3 & Genie 4 Showcase",
    media_url: "https://www.openaw.org/nixmas/day/9",
    location_url: "https://www.openaw.org/s/aitherium",
    cta_label: "View Vision Swarm",
    specs: ["Parallel Local Vision Workers", "Nano Banana 3 (Layers · Masks · Alpha · SVG · 8K)", "Genie 4 Live World in Iris & Eusyra"],
    links: [
      { label: "Explore s/aitherium", url: "https://www.openaw.org/s/aitherium" },
      { label: "Browse Vision Tools & Packs (index.aitherium.com/catalog)", url: "https://index.aitherium.com/catalog/" }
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
    deliverable: "Pack Drop ($2.99) + 2 Comedy Shorts",
    media_url: "https://www.openaw.org/nixmas/day/10",
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Browse Pack #2"
  },
  {
    day: 11,
    external_id: "day-11",
    date_label: "Dec 17",
    starts_at: "2026-12-17T16:00:00Z",
    ends_at: "2026-12-17T17:00:00Z",
    project_slug: "aitherium",
    category: "Memory · Catalog",
    bonus_badge: "BONUS DROP · A30.RUN + A30.SH + A30.REPORT",
    bonus_status: "bonus",
    bonus_title: "Bonus Drop: 339-Item Public One-Liner Catalog (a30.run · a30.sh · index.aitherium.com) + a30.report Trust Gate",
    bonus_summary: "Every public Aitherium launcher, service, agent, pack, brick/tool, skill, and shop item is now auto-generated into one searchable directory at index.aitherium.com/catalog/ with live cross-platform one-liners — `irm a30.run/<slug> | iex` on Windows PowerShell and `curl -fsSL a30.sh/<slug> | sh` on Linux/macOS/WSL2 — protected by our public link-reputation & auto-quarantine trust portal at a30.report.",
    bonus_url: "https://index.aitherium.com/catalog/",
    bonus_cta: "Browse 339-Item Catalog",
    teaser: "Keep agent context razor-sharp with surgical eviction — plus Bonus Drop: 339-item a30.run / a30.sh public one-liner catalog & a30.report trust gate.",
    title: "Context Accelerator & Surgical Memory + a30.run / a30.sh Public Catalog",
    description: "How AitherOS Pillar 2 manages layered context budgets, graph-backed recall, and surgical eviction so long-horizon agents never drown in stale logs — paired with our auto-generated 339-item Service/Agent/Tool/Pack/Skill/Shop directory (index.aitherium.com/catalog/), cross-platform a30.run (PowerShell) & a30.sh (POSIX sh) one-liners, and public link-reputation trust gate at a30.report.",
    deliverable: "45s Technical Short + Live 339-Item a30.run / a30.sh Catalog & a30.report Trust Portal",
    media_url: "https://www.openaw.org/nixmas/day/11",
    location_url: "https://index.aitherium.com/catalog/",
    cta_label: "Explore Public Catalog",
    specs: ["Pillar 2 Surgical Memory", "339 Public Items · 486 Routes", "a30.run (PS1) + a30.sh (POSIX sh)", "a30.report Trust & Abuse Gate"],
    links: [
      { label: "Browse Full Catalog (index.aitherium.com/catalog)", url: "https://index.aitherium.com/catalog/" },
      { label: "Machine-Readable JSON (a30.run/catalog.json)", url: "https://a30.run/catalog.json" },
      { label: "POSIX Shell Launchers (a30.sh)", url: "https://a30.sh/" },
      { label: "Link Reputation & Trust Portal (a30.report)", url: "https://a30.report/" },
      { label: "Explore Context Engine Docs", url: "https://developer.aitherium.com/" }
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
    bonus_badge: "BONUS DROP · SWARM100K ZERO-LIBC",
    bonus_status: "bonus",
    bonus_title: "Bonus Drop: Swarm100K — 110,000 Isolated Zero-Libc Agents (3.6 KB WASM + 5.2 KB ELF) in 17.3s for $0.00",
    bonus_summary: "Zero Python loops, zero containers, zero libc: one freestanding C99 binary (awzeal_micromath.c) compiled to a 3,684 B zero-import WASM module and a 5,240 B static x86-64 ELF (ldd: not a dynamic executable) with in-binary FIPS-180-4 SHA-256 receipts. Live measured: 100,000 freshly instantiated, memory-isolated WebAssembly.Instance agents spun up and torn down in 7.09s (14,103.5 isolated spawns/sec) PLUS 10,000 genuine fork/exec OS processes in 10.20s (980.1 OS spawns/sec, 10,000/10,000 SHA-256 bit-for-bit verified) — wired to a hard Lean 4.36.0 proof kernel (zero sorry/admit/axiom) and Z3 5.5.0 on DGX Spark (aitherzeal-35b-dgx) while our RTX 5090 stayed pinned at 99% running HARD-51.",
    bonus_url: "https://blog.aitherium.com/blog/110000-isolated-zero-libc-agents-17-seconds-zero-dollars",
    bonus_cta: "Read Swarm100K Engineering Post",
    teaser: "Architectural isolation beats prompt-level wishful thinking — plus VERIFIED Bonus Drop: Swarm100K Zero-Libc (100,000 isolated 3.6 KB WASM instances in 7.09s + 10,000 5.2 KB zero-libc OS processes in 10.20s + Lean 4.36.0 kernel gate for $0.00).",
    title: "Defeating Prompt Injection Without Deleting the Transformer",
    description: "Capability-scoped tool planes, strict trust boundaries, and deterministic verification gates that stop prompt injection without lobotomizing model usefulness. VERIFIED Bonus Drop (Swarm100K Zero-Libc + Formal Verification Harness): freestanding C99 micro-agent (awzeal_micromath.c) compiled with -nostdlib to 3,684 B zero-import WASM and 5,240 B static x86-64 ELF (0 shared libs) with in-binary FIPS-180-4 SHA-256 receipts. Executed 100,000 genuinely memory-isolated WebAssembly.Instance spawns in 7.09s (14,103.5/sec) and 10,000 genuine fork/exec OS processes in 10.20s (980.1/sec, 100% SHA-256 verified), paired with a hard Lean 4.36.0 proof kernel (rejecting sorry/admit/axiom) and Z3 5.5.0 on DGX Spark for $0.00.",
    deliverable: "irisfilm Security Short + Swarm100K Zero-Libc Runtime (3.6 KB WASM · 5.2 KB Static ELF · Lean 4.36.0 Kernel Gate)",
    media_url: "https://www.openaw.org/nixmas/day/12",
    location_url: "https://www.openaw.org/p/aitherium-security",
    cta_label: "Read Security Advisory",
    specs: ["100,000 Isolated WASM Spawns · 7.09s (14,103/s)", "10,000 Zero-Libc OS Processes · 10.20s (980/s)", "3,684 B WASM · 5,240 B Static ELF (0 Shared Libs)", "Lean 4.36.0 Kernel (Zero sorry) + Z3 5.5.0 · $0.00"],
    links: [
      { label: "Read Security Advisory", url: "https://www.openaw.org/p/aitherium-security" },
      { label: "Verified 11K Baseline: Swarm10K", url: "https://swarm10k.agentvs.ai/" },
      { label: "Full-Stack Architecture: 11K Agents -> Autonomous SOC & ShadowBroker", url: "https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker" },
      { label: "Swarm10K Engineering Blog", url: "https://blog.aitherium.com/blog/11068-zero-libc-security-agents-23-seconds-zero-dollars" }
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
    teaser: "Reimaging a desk-sized GB10 supercomputer onto awnix — 1M-token AitherZeal 35B v2 at 3.5-7x 4-bit speed.",
    title: "DGX Spark on awnix-hypr-gpu — 1M-Token Desk Supercomputer",
    description: "From factory Ubuntu to an atomic awnix-hypr-gpu workstation on 121 GB unified memory: running 1,048,576-token AitherZeal 35B v2 in 14.74 GiB (tq3) or 22.53 GiB (k16v3, 54.1 tok/s at 32K) — beating 4-bit Qwen4-35B-A3B by +13.1 points at 3.5-7x the speed on identical GB10 silicon.",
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
    bonus_badge: "EDUCATION · AW* STACK PRIMER",
    bonus_status: "bonus",
    bonus_title: "Bonus Drop: The aw* Stack Field Guide — Every Brick Explained in Plain English",
    bonus_summary: "A zero-jargon education series breaking down the composable aw* agent OS stack — one brick at a time, each installable offline with zero account: awnix (immutable Linux), awzeal (2.5 MB local CUDA/WASM inference), awdk (agent SDK), awsh (multi-harness shell), awgit (semantic AST git + leases), awseal (Ed25519 receipts), awrise (audited scheduled wakes), awrun (sandboxed runners), and awkno (offline man pages).",
    bonus_url: "https://aitherium.org/",
    bonus_cta: "Explore the aw* Stack",
    teaser: "The sovereign edge architecture blueprint + plain-English aw* Stack Field Guide (awnix, awzeal, awdk, awsh, awgit, awseal, awrise, awrun).",
    title: "Hearth x Sovereign Home Architecture + aw* Stack Field Guide",
    description: "A crisp architectural walkthrough and plain-English education drop showing how the composable aw* bricks fit together into a verifiable, air-gap-capable workstation: awnix (OS), awzeal (local CUDA/WASM runtime), awdk (agent runtime), awsh (harness shell), awgit (conflict-free agent git), awseal (Ed25519 signing), awrise (audited cron wakes), and awrun (confined execution).",
    deliverable: "60s Architecture Cutdown + aw* Stack Interactive Field Guide & Cheat Sheet",
    media_url: "https://www.openaw.org/nixmas/day/14",
    location_url: "https://aitherium.org/",
    cta_label: "Explore aw* Stack",
    specs: ["awnix · awzeal · awdk · awsh", "awgit · awseal · awrise · awrun", "Install Any Brick Offline ($0)", "Plain-English Architecture Guide"],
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
    deliverable: "Pack Drop ($2.99) + Audio2Face Lip-Sync Short",
    media_url: "https://www.openaw.org/nixmas/day/15",
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "See Pack #3"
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
    cta_label: "Explore BookWorld"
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
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Watch Timelapse"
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
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Watch Holiday Special"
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
    cta_label: "Read the Reveal"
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
    deliverable: "Creator Pack ($2.99) + Brand Showcase",
    media_url: "https://www.openaw.org/nixmas/day/20",
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Get Creator Kit"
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
    bonus_title: "Bonus Drop: Aither Auto-Ontology — Zero-Hallucination Local Semantic Data Warehouse & Text-to-SQL",
    bonus_summary: "Apache Ossie YAML semantic modeling running locally over PostgreSQL so agents answer ops, CRM, and storage questions via verified Text-to-SQL with zero schema hallucination — powering both OccupySaaS tenants and local AI Disk Prospector (`storage_ontology`).",
    bonus_url: "https://index.aitherium.com/catalog/#service:aither-auto-ontology",
    bonus_cta: "Inspect Auto-Ontology",
    teaser: "Four open-sovereign replacements for bloated SaaS subscriptions — plus Bonus Drop: Aither Auto-Ontology (Apache Ossie local semantic Text-to-SQL).",
    title: "OccupySaaS: SalesCompel, ZeroAuthy, SignXLine, GrantDesk + Auto-Ontology",
    description: "A rapid montage of the OccupySaaS open-sovereign business suite — CRM, identity, e-signatures, and grant workflows running on your own infrastructure — paired with local Aither Auto-Ontology for data-model-grounded codegen and zero-hallucination Text-to-SQL over PostgreSQL, plus public link-trust verification via a30.report.",
    deliverable: "Sovereign Suite Montage + Apache Ossie Auto-Ontology Blueprint",
    media_url: "https://www.openaw.org/nixmas/day/21",
    location_url: "https://www.openaw.org/s/occupysaas",
    cta_label: "Explore s/occupysaas",
    specs: ["SalesCompel · ZeroAuthy · SignXLine · GrantDesk", "Apache Ossie Semantic YAML", "Zero-Hallucination Local Text-to-SQL", "a30.report Trust Portal"],
    links: [
      { label: "Explore s/occupysaas", url: "https://www.openaw.org/s/occupysaas" },
      { label: "Aither Auto-Ontology in Catalog", url: "https://index.aitherium.com/catalog/#service:aither-auto-ontology" },
      { label: "AitherTrust / a30.report", url: "https://a30.report/" }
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
    bonus_title: "Bonus Drop: Free Open-Source aw* Packs + Build-Your-Own Pack Workshop",
    bonus_summary: "Every community and OSS integration pack in awpack ships 100% FREE (tier: free, $0, zero paywall) — including BeadSpace, GobboNet, Persona (VRChat/VRoid avatars), Math-Swarm (Lean 4 + Z3 + 3.6 KB zero-libc WASM), Storage Prospector (7-tool local disk triage + Auto-Ontology SQL + Strata archive + Nexus recall), GraphRAG, openAW, and AitherBrowser — plus a 5-minute hands-on workshop (`adk pack new` -> `validate` -> `dev` -> `build` -> `install`) to package any tool for your local agent.",
    bonus_url: "https://index.aitherium.com/catalog/",
    bonus_cta: "Browse Free aw* Packs",
    teaser: "Stop polishing prompts; put the precision in the harness — plus Free Open-Source aw* Packs Drop (BeadSpace, GobboNet, VRoid Persona, Math-Swarm, Storage Prospector, GraphRAG) & Build-Your-Own Pack Workshop.",
    title: "Ramble-Driven Development + Free Open-Source aw* Packs Drop",
    description: "The measured operating doctrine from 27,939 prompts — paired with our Free Open-Source aw* Packs Drop & Education Workshop. Install community and OSS integration packs for $0 with zero paywall (BeadSpace, GobboNet, VRChat/VRoid Persona avatars, Math-Swarm with Lean 4 + Z3 + zero-libc WASM, Storage Prospector, GraphRAG, openAW) in one line via `a30.run/pack/<name>` or `a30.sh/pack/<name>`, and learn how to scaffold, validate, and ship your own agent tool pack in 5 minutes with `adk pack new`.",
    deliverable: "Dev Workflow Reel + Free aw* Packs Catalog + 5-Min Pack Authoring Guide",
    media_url: "https://www.openaw.org/nixmas/day/22",
    location_url: "https://www.openaw.org/s/openaw",
    cta_label: "Explore Free Packs",
    specs: ["100% Free OSS Packs ($0)", "BeadSpace · GobboNet · VRoid Persona", "Math-Swarm · Storage Prospector", "1-Line Install (a30.run · a30.sh)"],
    links: [
      { label: "Explore s/openaw", url: "https://www.openaw.org/s/openaw" },
      { label: "Browse All Packs (index.aitherium.com/catalog)", url: "https://index.aitherium.com/catalog/" },
      { label: "Storage Prospector Pack (a30.run/pack/storage-prospector)", url: "https://a30.run/pack/storage-prospector" },
      { label: "Get awdk & Free Packs on GitHub", url: "https://github.com/Aitherium/awdk" },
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
    bonus_badge: "BONUS DROP · DRIVE-RECLAIM KIT",
    bonus_status: "bonus",
    bonus_title: "Bonus Drop: AI Disk Prospector + Safe Minimal Windows Debloat & Ghost-App Purge (Nixmas Drive-Reclaim Challenge)",
    bonus_summary: "Shrinking C: to dual-boot awnix — or keeping a clean Windows partition? Run `irm a30.run/prospect | iex` (or `curl -fsSL a30.sh/prospect | sh` on Linux/macOS) for a read-only, zero-cloud local AI disk audit that separates safe bloat from stale important files, plus `irm a30.run/debloat | iex` for a reversible Minimal/AwnixHost Windows debloat & ghost-game purge (System Restore + JSON -Revert; hard-protects WSL2, GPU drivers & Defender). Share your redacted GB reclaimed in #25-days-of-nixmas.",
    bonus_url: "https://goodbyewindows.sh/?skip=1#prospector",
    bonus_cta: "Try Disk Prospector & Debloat",
    teaser: "Bare-metal Framework 13/16 laptop running polished awnix-hypr — plus Bonus Drop: AI Disk Prospector (a30.run/prospect · a30.sh/prospect) & Safe Minimal Windows Debloat (a30.run/debloat).",
    title: "Framework Laptop First Look: awnix on Bare Metal + Drive-Reclaim Kit",
    description: "Cold boot with LUKS2 + TPM2, HiDPI scaling, fingerprint unlock, s2idle power guards, USB4 docking, and local Vulkan inference running live on Framework hardware — paired with our reversible pre-dual-boot cleanup kit: AI Disk Prospector (awstorage prospect with free local Ollama/Bonsai AI, zero cloud upload) and Safe Minimal Windows Debloat + Ghost-App Purge (System Restore + JSON -Revert).",
    deliverable: "Hardware Walkthrough Video + 1-Line Disk Prospector & Safe Windows Debloat Kit",
    media_url: "https://www.openaw.org/nixmas/day/23",
    location_url: "https://goodbyewindows.sh/?skip=1#prospector",
    cta_label: "Open Drive-Reclaim Kit",
    specs: ["Framework 13/16 · LUKS2 + TPM2", "irm a30.run/prospect | iex · a30.sh/prospect", "irm a30.run/debloat | iex (Reversible -Revert)", "Nixmas Drive-Reclaim Challenge ($0 Local AI)"],
    links: [
      { label: "AI Disk Prospector Guide (a30.run/prospect)", url: "https://a30.run/prospect" },
      { label: "Safe Minimal Windows Debloat (a30.run/debloat)", url: "https://a30.run/debloat" },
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
    teaser: "Full product tour inside Eusyra Studio — MixDesk, DarkMatter 3D, Nano Banana 3 (8K/layers/SVG) & Genie 4 Live World.",
    title: "Inside Eusyra Studio: From Prompt to Cinema (Nano Banana 3 + Genie 4)",
    description: "Walk through MixDesk, DarkMatter 3D staging, Nano Banana 3 layered 8K/masks/alpha/SVG rendering, Genie 4 Live World, neural voiceover, and one-click pack publishing — everything shipping in Eusyra Studio on January 1.",
    deliverable: "Eusyra Studio Product Tour",
    media_url: "https://www.openaw.org/nixmas/day/24",
    location_url: "https://www.openaw.org/s/eusyra",
    cta_label: "Tour Eusyra Studio",
    specs: ["MixDesk · DarkMatter 3D", "Nano Banana 3 (Layers · Masks · Alpha · SVG · 8K)", "Genie 4 Live World", "Neural Voiceover + 1-Click Packs"],
    links: [
      { label: "Tour Eusyra Studio (s/eusyra)", url: "https://www.openaw.org/s/eusyra" },
      { label: "Explore Creative Packs in Catalog", url: "https://index.aitherium.com/catalog/" }
    ]
  },
  {
    day: 25,
    external_id: "day-25",
    date_label: "Dec 31",
    starts_at: "2026-12-31T16:00:00Z",
    ends_at: "2026-12-31T17:00:00Z",
    project_slug: "openaw",
    category: "Finale",
    teaser: "New Year's Eve countdown to the January 1 launch.",
    title: "New Year's Eve Countdown: Hearth Official Launch (Free)",
    description: "The 90-second year-in-review finale bringing together all 25 drops as we count down the final hours to Hearth — the free base desktop with family apps, tools, and your local Aither agent — on January 1, 2027.",
    deliverable: "90s Launch Eve Finale",
    media_url: "https://www.openaw.org/nixmas/day/25",
    location_url: "https://www.openaw.org/nixmas",
    cta_label: "Join Launch Countdown"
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
        deliverable: day.deliverable,
        media_url: day.media_url,
        video_url: day.video_url || "",
        video_vertical_url: day.video_vertical_url || "",
        poster_url: day.poster_url || "",
        video_duration: day.video_duration || "",
        location_url: (dbRow && dbRow.location_url) || day.location_url,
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
      deliverable: "",
      media_url: "",
      video_url: "",
      video_vertical_url: "",
      poster_url: "",
      video_duration: "",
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
