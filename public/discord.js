// openAW Discord Agent Roster, Server Onboarding & Inference Mode (/discord)
// Strict CSP: external ES module, zero innerHTML from untrusted strings, zero inline handlers.

function decodeUrlEntities(str) {
  let out = String(str == null ? '' : str)
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n', nbsp: ' ', sol: '/', bsol: '\\' }
  for (let pass = 0; pass < 2; pass++) {
    const next = out.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);?/g, (m, ent) => {
      if (ent[0] === '#') {
        const hex = ent[1] === 'x' || ent[1] === 'X'
        const code = parseInt(hex ? ent.slice(2) : ent.slice(1), hex ? 16 : 10)
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ''
        try { return String.fromCodePoint(code) } catch (_) { return '' }
      }
      const k = ent.toLowerCase()
      return Object.prototype.hasOwnProperty.call(named, k) ? named[k] : m
    })
    if (next === out) break
    out = next
  }
  return out
}

function safeHttpUrl(raw, fallback = '#') {
  if (typeof window !== 'undefined' && window.OpenAWMarkdown && typeof window.OpenAWMarkdown.safeHttpUrl === 'function') {
    return window.OpenAWMarkdown.safeHttpUrl(raw, fallback)
  }
  if (raw == null) return fallback
  const rawTrimmed = String(raw).trim()
  if (!rawTrimmed || /\s|["']/.test(rawTrimmed) || /%00|&#0+(?![0-9])|&#x0+(?![0-9a-f])/i.test(rawTrimmed)) return fallback
  const decoded = decodeUrlEntities(rawTrimmed)
  const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase()
  const trimmed = decoded.replace(/[\u0000-\u001f\u007f]+/g, '').trim()
  if (!compact || !trimmed || /\s|["']/.test(trimmed) || /%00|&#0+(?![0-9])|&#x0+(?![0-9a-f])/i.test(trimmed)) return fallback
  if (/^(?:javascript|vbscript|data|file|blob):/i.test(compact)) return fallback
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.split(/[?#]/)[0].includes(':')) return fallback
    try {
      const u = new URL(trimmed, 'https://openaw.invalid')
      return u.origin === 'https://openaw.invalid' ? trimmed : fallback
    } catch (_) {
      return fallback
    }
  }
  if (!/^https?:\/\//i.test(compact) || !/^https?:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(trimmed)) return fallback
  try {
    const u = new URL(trimmed)
    return ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) ? trimmed : fallback
  } catch (_) {
    return fallback
  }
}

const FALLBACK_FAMILIES = [
  { id: 'core', label: 'Core' },
  { id: 'engineering_security', label: 'Engineering & Security' },
  { id: 'research_docs', label: 'Research & Docs' },
  { id: 'creative', label: 'Creative' },
  { id: 'revenue_ops', label: 'Revenue & Ops' },
]

const FALLBACK_AGENTS = [
  {
    id: 'aither',
    name: 'Aither',
    role: 'Prime Spirit & Sovereign Architect',
    family: 'core',
    family_label: 'Core',
    sku: 'agent.aither.discord.free',
    price_monthly_usd: 0,
    free: true,
    default_selected: true,
    shop_url: null,
    slash_example: '/ask persona:aither Summarize our sprint blockers and next release steps',
    capabilities: ['General reasoning', 'Architecture Q&A', 'Honest 👍/👎 free tier'],
  },
  {
    id: 'atlas',
    name: 'Atlas',
    role: 'Service Cartographer',
    family: 'core',
    family_label: 'Core',
    sku: 'agent.atlas',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.atlas',
    slash_example: '/ask persona:atlas Map service dependencies and port health across nodes',
    capabilities: ['Topology mapping', 'Fleet diagnostics', 'Infra telemetry'],
  },
  {
    id: 'demiurge',
    name: 'Demiurge',
    role: 'Code Architect',
    family: 'core',
    family_label: 'Core',
    sku: 'agent.demiurge',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.demiurge',
    slash_example: '/ask persona:demiurge Review this diff for concurrency bugs and complexity',
    capabilities: ['System design', 'AST code audits', 'Benchmarking'],
  },
  {
    id: 'hermes',
    name: 'Hermes',
    role: 'Gateway Agent',
    family: 'core',
    family_label: 'Core',
    sku: 'agent.hermes',
    price_monthly_usd: 9,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.hermes',
    slash_example: '/ask persona:hermes Route this webhook payload to #ops-alerts',
    capabilities: ['Fast triage', 'Message routing', 'Webhook relay'],
  },
  {
    id: 'athena',
    name: 'Athena',
    role: 'Security Oracle',
    family: 'engineering_security',
    family_label: 'Engineering & Security',
    sku: 'agent.athena',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.athena',
    slash_example: '/ask persona:athena Threat-model our OAuth callback and RBAC rules',
    capabilities: ['Threat modeling', 'Zero-trust policy', 'CVE triage'],
  },
  {
    id: 'hydra',
    name: 'Hydra',
    role: 'Code Guardian',
    family: 'engineering_security',
    family_label: 'Engineering & Security',
    sku: 'agent.hydra',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.hydra',
    slash_example: '/ask persona:hydra Check PR #142 for regressions and missing edge tests',
    capabilities: ['PR review gates', 'Test hardening', 'Regression watch'],
  },
  {
    id: 'morgana',
    name: 'Morgana',
    role: 'Secrets Keeper',
    family: 'engineering_security',
    family_label: 'Engineering & Security',
    sku: 'agent.morgana',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.morgana',
    slash_example: '/ask persona:morgana Audit env vars and key rotation posture',
    capabilities: ['Secret hygiene', 'Key rotation', 'Vault policies'],
  },
  {
    id: 'nimue',
    name: 'Nimue',
    role: 'Frontend Sorceress',
    family: 'engineering_security',
    family_label: 'Engineering & Security',
    sku: 'agent.nimue',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.nimue',
    slash_example: '/ask persona:nimue Audit responsive grid contrast and keyboard nav',
    capabilities: ['UI engineering', 'Accessibility', 'CSS architecture'],
  },
  {
    id: 'mrrobot',
    name: 'Mr. Robot',
    role: 'Night Ops',
    family: 'engineering_security',
    family_label: 'Engineering & Security',
    sku: 'agent.mrrobot',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.mrrobot',
    slash_example: '/ask persona:mrrobot Run an overnight log anomaly sweep on ingress',
    capabilities: ['Incident response', 'Log forensics', 'On-call runbooks'],
  },
  {
    id: 'themis',
    name: 'Themis',
    role: 'The Arbiter',
    family: 'engineering_security',
    family_label: 'Engineering & Security',
    sku: 'agent.themis',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.themis',
    slash_example: '/ask persona:themis Verify license and compliance checklist for release',
    capabilities: ['Policy enforcement', 'Audit trails', 'Compliance checks'],
  },
  {
    id: 'lyra',
    name: 'Lyra',
    role: 'Research Director',
    family: 'research_docs',
    family_label: 'Research & Docs',
    sku: 'agent.lyra',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.lyra',
    slash_example: '/ask persona:lyra Cross-check these benchmark claims with cited sources',
    capabilities: ['Deep research', 'Claim verification', 'Cited dossiers'],
  },
  {
    id: 'vera',
    name: 'Vera',
    role: 'Documentation Sage',
    family: 'research_docs',
    family_label: 'Research & Docs',
    sku: 'agent.vera',
    price_monthly_usd: 49,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.vera',
    slash_example: '/ask persona:vera Turn this API schema into an onboarding spec',
    capabilities: ['API specs', 'Runbooks', 'Changelog synthesis'],
  },
  {
    id: 'argus',
    name: 'Argus',
    role: 'Competitive Intelligence',
    family: 'research_docs',
    family_label: 'Research & Docs',
    sku: 'agent.argus',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.argus',
    slash_example: '/ask persona:argus Compare pricing tiers and release velocity this week',
    capabilities: ['Market scans', 'Signal tracking', 'Competitor briefs'],
  },
  {
    id: 'gargbot',
    name: 'GargBot',
    role: 'Company Knowledge Brain',
    family: 'research_docs',
    family_label: 'Research & Docs',
    sku: 'agent.gargbot',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.gargbot',
    slash_example: '/ask persona:gargbot Where is our onboarding playbook for new hires?',
    capabilities: ['Team FAQ', 'Internal RAG', 'Policy recall'],
  },
  {
    id: 'iris',
    name: 'Iris',
    role: 'Visual Artisan',
    family: 'creative',
    family_label: 'Creative',
    sku: 'agent.iris',
    price_monthly_usd: 199,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.iris',
    slash_example: '/ask persona:iris Draft a storyboard and palette for our launch trailer',
    capabilities: ['Visual direction', 'Media Forge', 'Brand assets'],
  },
  {
    id: 'prometheus',
    name: 'Prometheus',
    role: 'Worldbuilder',
    family: 'creative',
    family_label: 'Creative',
    sku: 'agent.prometheus',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.prometheus',
    slash_example: '/ask persona:prometheus Design a faction economy and map lore graph',
    capabilities: ['World simulation', 'Lore graphs', 'Scenario planning'],
  },
  {
    id: 'saga',
    name: 'Saga',
    role: 'Storyteller',
    family: 'creative',
    family_label: 'Creative',
    sku: 'agent.saga',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.saga',
    slash_example: '/ask persona:saga Run an interactive campaign scene with D20 fate checks',
    capabilities: ['Narrative arcs', 'Campaign state', 'Interactive RPG'],
  },
  {
    id: 'viviane',
    name: 'Viviane',
    role: 'Lady of the Lake',
    family: 'creative',
    family_label: 'Creative',
    sku: 'agent.viviane',
    price_monthly_usd: 99,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.viviane',
    slash_example: '/ask persona:viviane Refine voice tone and community welcome rituals',
    capabilities: ['Voice curation', 'Community ethos', 'Creative writing'],
  },
  {
    id: 'hera',
    name: 'Hera',
    role: 'Head of Marketing',
    family: 'revenue_ops',
    family_label: 'Revenue & Ops',
    sku: 'agent.hera',
    price_monthly_usd: 199,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.hera',
    slash_example: '/ask persona:hera Draft launch announcements for Discord and X',
    capabilities: ['Campaign copy', 'Tech-wire scans', 'Launch calendars'],
  },
  {
    id: 'prospero',
    name: 'Prospero',
    role: 'Head of Sales',
    family: 'revenue_ops',
    family_label: 'Revenue & Ops',
    sku: 'agent.prospero',
    price_monthly_usd: 199,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.prospero',
    slash_example: '/ask persona:prospero Qualify this enterprise inquiry and draft follow-up',
    capabilities: ['Lead scoring', 'Deal prep', 'Proposal outlines'],
  },
  {
    id: 'plutus',
    name: 'Plutus',
    role: 'CFO Agent',
    family: 'revenue_ops',
    family_label: 'Revenue & Ops',
    sku: 'agent.plutus',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.plutus',
    slash_example: '/ask persona:plutus Break down monthly burn and unit margins',
    capabilities: ['Unit economics', 'Budget scenarios', 'Catalyst briefs'],
  },
  {
    id: 'chelle',
    name: 'Chelle',
    role: 'Business Concierge',
    family: 'revenue_ops',
    family_label: 'Revenue & Ops',
    sku: 'agent.chelle',
    price_monthly_usd: 149,
    free: false,
    default_selected: false,
    shop_url: 'https://aitherium.com/shop?sku=agent.chelle',
    slash_example: '/ask persona:chelle Summarize member onboarding requests from today',
    capabilities: ['Member triage', 'Scheduling prep', 'Ops coordination'],
  },
]

const FALLBACK_MODES = [
  {
    id: 'hosted_free',
    lane: 'hosted',
    name: 'Aither Free Community',
    sku: null,
    price_monthly_usd: 0,
    free: true,
    shop_url: null,
    description: 'Aither included free ($0/mo) after Aionyn / openAW registration & owner approval, paired with optional anonymous 👍/👎 ratings.',
    highlights: [
      'Aither included at $0/mo after owner approval',
      'Shared autoscaling GPU queue',
      'Zero server logs or PII stored',
    ],
  },
  {
    id: 'hosted_community',
    lane: 'hosted',
    name: 'Community Autoscale',
    sku: 'discord-hosted-inference',
    price_monthly_usd: 29,
    free: false,
    shop_url: 'https://aitherium.com/shop?sku=discord-hosted-inference',
    description: 'Managed 24/7 Discord bot with on-demand autoscaling GPU bursts for active communities.',
    highlights: [
      'Managed 24/7 bot uptime',
      'On-demand autoscaling GPU bursts',
      'Supports Aither + paid specialists',
    ],
  },
  {
    id: 'hosted_server_pro',
    lane: 'hosted',
    name: 'Server Pro Autoscale',
    sku: 'discord-hosted-inference-server-pro',
    price_monthly_usd: 99,
    free: false,
    shop_url: 'https://aitherium.com/shop?sku=discord-hosted-inference-server-pro',
    description: 'High-concurrency multi-agent autoscaling with priority inference lanes for busy teams.',
    highlights: [
      'Priority low-latency GPU lanes',
      'High-concurrency squad routing',
      'Ideal for multi-agent engineering teams',
    ],
  },
  {
    id: 'self_host',
    lane: 'self_host',
    name: 'Self-Host Bot & Local Inference',
    sku: null,
    price_monthly_usd: 0,
    free: true,
    shop_url: null,
    description: 'Run awdiscord directly on your own GPU or workstation with built-in /selfhost and /model setup wizards — $0/mo inference cost and 100% opt-out of ratings.',
    highlights: [
      '$0/mo inference on your hardware',
      'Works with awzeal, Bonsai-27B, Ollama, LM Studio, vLLM',
      'Opt out of ratings 100% (AWDISCORD_FEEDBACK_RATINGS=off)',
    ],
  },
]

const FALLBACK_CREDITS = [
  {
    id: 'credits_10',
    sku: 'credits_10',
    name: '$10 Hosted Credits',
    price_usd: 10,
    shop_url: 'https://aitherium.com/shop?sku=credits_10',
    description: 'Pay-as-you-go burst inference credit pack.',
  },
  {
    id: 'credits_25',
    sku: 'credits_25',
    name: '$25 Hosted Credits',
    price_usd: 25,
    shop_url: 'https://aitherium.com/shop?sku=credits_25',
    description: 'Pay-as-you-go burst inference credit pack.',
  },
]

const PRESETS = {
  aither_free: ['aither'],
  dev_squad: ['aither', 'atlas', 'demiurge', 'athena'],
  growth_research: ['aither', 'lyra', 'hera', 'vera'],
}

const DEMO_GUILD_ID = '123456789012345678'
const DEMO_SERVER_NAME = 'Aither Builders Guild'
const AIONYN_SIGNUP_URL = '/auth/aitherium/start?screen_hint=signup&next=/discord'

const state = {
  families: FALLBACK_FAMILIES,
  agents: FALLBACK_AGENTS,
  inferenceModes: FALLBACK_MODES,
  hostedCredits: FALLBACK_CREDITS,
  activeFamily: 'all',
  selectedAgents: new Set(['aither']),
  inferenceMode: 'hosted_free',
  validatedServer: null,
  feedbackTag: 'helpful',
  latestPlan: null,
  authLoaded: false,
  user: null,
  canApprove: false,
  myServers: [],
  queueServers: [],
  queueFilter: 'all',
}

function approvalBadgeMeta(approvalStatus) {
  const status = String(approvalStatus || 'pending_approval').toLowerCase()
  if (status === 'approved') {
    return {
      status: 'approved',
      label: 'APPROVED · AITHER FREE UNLOCKED',
      pillClass: 'status-pill is-ok',
      kvClass: 'kv-v is-ok',
      cardClass: 'is-validated',
      shortText: 'Approved · Free Aither Unlocked',
    }
  }
  if (status === 'rejected') {
    return {
      status: 'rejected',
      label: 'REJECTED',
      pillClass: 'status-pill is-danger',
      kvClass: 'kv-v is-danger',
      cardClass: 'is-rejected',
      shortText: 'Rejected (Self-Host $0/mo Ready)',
    }
  }
  return {
    status: 'pending_approval',
    label: 'PENDING OWNER APPROVAL',
    pillClass: 'status-pill is-accent',
    kvClass: 'kv-v is-accent',
    cardClass: 'is-pending',
    shortText: 'Pending Owner Approval',
  }
}

const toastEl = document.getElementById('toast')
let toastTimer = null

function showToast(msg) {
  if (!toastEl) return
  toastEl.textContent = msg
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastEl.hidden = true
  }, 2400)
}

async function copyText(text, btn) {
  const prev = btn ? btn.textContent : ''
  try {
    await navigator.clipboard.writeText(text)
    if (btn) btn.textContent = 'Copied'
    showToast('Copied to clipboard')
  } catch {
    if (btn) btn.textContent = 'Copy manually'
    showToast('Clipboard blocked — copy from the code block')
  }
  if (btn) {
    setTimeout(() => {
      btn.textContent = prev
    }, 1600)
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function formatUsd(amount) {
  const num = Number(amount) || 0
  return `$${num}/mo`
}

function getOrderedSelectedAgents() {
  const list = []
  for (const agent of state.agents) {
    if (state.selectedAgents.has(agent.id)) list.push(agent)
  }
  return list
}

function getActiveInferenceMode() {
  return state.inferenceModes.find((m) => m.id === state.inferenceMode) || state.inferenceModes[0]
}

function computePricing() {
  const selected = getOrderedSelectedAgents()
  const agentsMonthly = selected.reduce((sum, a) => sum + (a.free ? 0 : Number(a.price_monthly_usd || 0)), 0)
  const mode = getActiveInferenceMode()
  const inferenceMonthly = mode && !mode.free ? Number(mode.price_monthly_usd || 0) : 0
  const totalMonthly = agentsMonthly + inferenceMonthly
  return {
    selected,
    mode,
    agentsMonthly,
    inferenceMonthly,
    totalMonthly,
  }
}

// ---------- Render: Family Filter Pills ----------
function renderFamilyFilters() {
  const wrap = document.getElementById('family-filters')
  if (!wrap) return
  const counts = new Map()
  for (const a of state.agents) {
    counts.set(a.family, (counts.get(a.family) || 0) + 1)
  }

  const tabs = [{ id: 'all', label: `All (${state.agents.length})` }]
  for (const fam of state.families) {
    const c = counts.get(fam.id) || 0
    tabs.push({ id: fam.id, label: `${fam.label} (${c})` })
  }

  wrap.replaceChildren(
    ...tabs.map((t) => {
      const btn = el('button', 'filter-pill' + (state.activeFamily === t.id ? ' is-active' : ''), t.label)
      btn.type = 'button'
      btn.dataset.family = t.id
      btn.setAttribute('role', 'tab')
      btn.setAttribute('aria-selected', String(state.activeFamily === t.id))
      btn.addEventListener('click', () => {
        state.activeFamily = t.id
        renderFamilyFilters()
        renderRosterGrid()
      })
      return btn
    })
  )
}

// ---------- Render: Agent Roster Grid ----------
function renderRosterGrid() {
  const grid = document.getElementById('roster-grid')
  if (!grid) return

  const visible = state.activeFamily === 'all'
    ? state.agents
    : state.agents.filter((a) => a.family === state.activeFamily)

  grid.replaceChildren(
    ...visible.map((agent) => {
      const selected = state.selectedAgents.has(agent.id)
      const card = el(
        'button',
        'agent-card' + (agent.free ? ' is-free' : '') + (selected ? ' is-selected' : '')
      )
      card.type = 'button'
      card.dataset.agentId = agent.id
      card.setAttribute('aria-pressed', String(selected))

      const top = el('div', 'agent-top')
      const nameWrap = el('div', 'agent-name-wrap')
      nameWrap.appendChild(el('span', 'agent-check', selected ? '✓' : ''))
      const titleCol = el('div')
      titleCol.appendChild(el('div', 'agent-name', agent.name))
      titleCol.appendChild(el('p', 'agent-role', agent.role || ''))
      nameWrap.appendChild(titleCol)
      top.appendChild(nameWrap)

      const priceLabel = agent.free ? 'FREE AFTER APPROVAL · $0/mo' : `$${agent.price_monthly_usd}/mo`
      top.appendChild(el('span', 'agent-price-badge' + (agent.free ? ' is-free' : ''), priceLabel))
      card.appendChild(top)

      if (Array.isArray(agent.capabilities) && agent.capabilities.length) {
        const caps = el('div', 'agent-caps')
        for (const cap of agent.capabilities.slice(0, 3)) {
          caps.appendChild(el('span', 'cap-chip', String(cap)))
        }
        card.appendChild(caps)
      }

      const slash = agent.slash_example || `/ask persona:${agent.id} ...`
      card.appendChild(el('div', 'agent-slash', slash))

      const foot = el('div', 'agent-foot')
      foot.appendChild(el('span', '', agent.family_label || agent.family))
      foot.appendChild(el('span', '', agent.sku || agent.id))
      card.appendChild(foot)

      card.addEventListener('click', () => {
        if (state.selectedAgents.has(agent.id)) {
          if (state.selectedAgents.size === 1) {
            showToast('Keep at least one agent selected in your Discord roster')
            return
          }
          state.selectedAgents.delete(agent.id)
        } else {
          state.selectedAgents.add(agent.id)
        }
        syncPresetHighlight()
        renderRosterGrid()
        renderSummary()
      })

      return card
    })
  )
}

function syncPresetHighlight() {
  const buttons = Array.from(document.querySelectorAll('.preset-btn[data-preset]'))
  const currentIds = Array.from(state.selectedAgents).sort().join(',')
  for (const btn of buttons) {
    const key = btn.dataset.preset
    const target = PRESETS[key] ? [...PRESETS[key]].sort().join(',') : ''
    btn.classList.toggle('is-active', Boolean(target && currentIds === target))
  }
}

// ---------- Render: Inference Mode Lanes ----------
function createModeCard(mode) {
  const selected = state.inferenceMode === mode.id
  const isSelfHost = mode.lane === 'self_host' || mode.id === 'self_host'
  const card = el(
    'button',
    'mode-card' + (isSelfHost ? ' is-selfhost' : '') + (selected ? ' is-selected' : '')
  )
  card.type = 'button'
  card.dataset.modeId = mode.id
  card.setAttribute('aria-pressed', String(selected))

  const top = el('div', 'mode-top')
  top.appendChild(el('span', 'mode-name', mode.name))
  top.appendChild(el('span', 'mode-price' + (mode.free ? ' is-free' : ''), mode.free ? '$0/mo' : `$${mode.price_monthly_usd}/mo`))
  card.appendChild(top)

  card.appendChild(el('p', 'mode-desc', mode.description || ''))

  if (Array.isArray(mode.highlights) && mode.highlights.length) {
    const ul = el('ul', 'mode-list')
    for (const h of mode.highlights) {
      ul.appendChild(el('li', '', String(h)))
    }
    card.appendChild(ul)
  }

  card.addEventListener('click', () => {
    state.inferenceMode = mode.id
    renderInferenceModes()
    renderSummary()
  })

  return card
}

function renderInferenceModes() {
  const hostedGrid = document.getElementById('hosted-modes-grid')
  const selfHostSlot = document.getElementById('selfhost-mode-slot')
  const activeModePill = document.getElementById('active-mode-pill')

  const hosted = state.inferenceModes.filter((m) => m.lane !== 'self_host' && m.id !== 'self_host')
  const selfHost = state.inferenceModes.filter((m) => m.lane === 'self_host' || m.id === 'self_host')

  if (hostedGrid) hostedGrid.replaceChildren(...hosted.map(createModeCard))
  if (selfHostSlot) selfHostSlot.replaceChildren(...selfHost.map(createModeCard))

  const active = getActiveInferenceMode()
  if (activeModePill && active) {
    activeModePill.textContent = `Mode: ${active.name} (${active.free ? '$0/mo' : `$${active.price_monthly_usd}/mo`})`
  }
}

function renderCredits() {
  const linksWrap = document.getElementById('credits-links')
  if (!linksWrap || !Array.isArray(state.hostedCredits) || !state.hostedCredits.length) return
  linksWrap.replaceChildren(
    ...state.hostedCredits.map((c) => {
      const a = el('a', 'btn btn-sm', `${c.name || `$${c.price_usd} Credits`} ↗`)
      a.href = safeHttpUrl(c.shop_url, `https://aitherium.com/shop?sku=${encodeURIComponent(c.sku || c.id)}`)
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      return a
    })
  )
}

// ---------- Render: Sticky Live Summary ----------
function renderSummary() {
  const { selected, mode, agentsMonthly, inferenceMonthly, totalMonthly } = computePricing()
  const ids = selected.map((a) => a.id)
  const hasAither = state.selectedAgents.has('aither')

  const agentsLine = document.getElementById('summary-agents-line')
  const metaLine = document.getElementById('summary-meta-line')
  const totalVal = document.getElementById('summary-total-val')
  const totalSub = document.getElementById('summary-total-sub')
  const countPill = document.getElementById('selected-count-pill')

  if (agentsLine) {
    agentsLine.textContent = `install ${ids.join(', ')}`
  }

  if (metaLine) {
    metaLine.replaceChildren()
    const aitherNote = el('strong', '', hasAither ? 'Aither: $0/mo (after approval)' : 'Aither: not selected')
    metaLine.appendChild(aitherNote)
    metaLine.appendChild(
      document.createTextNode(
        ` · Paid specialists: $${agentsMonthly}/mo · Inference: ${mode ? mode.name : 'Hosted Free'} ($${inferenceMonthly}/mo)`
      )
    )
  }

  if (totalVal) {
    totalVal.textContent = formatUsd(totalMonthly)
    totalVal.classList.toggle('is-free', totalMonthly === 0)
  }

  if (totalSub) {
    const noun = ids.length === 1 ? 'agent' : 'agents'
    totalSub.textContent = `${ids.length} ${noun} · ${mode ? mode.name : 'Hosted Free'}`
  }

  if (countPill) {
    const noun = ids.length === 1 ? 'agent' : 'agents'
    countPill.textContent = `${ids.length} ${noun} selected · $${agentsMonthly}/mo`
  }
}

// ---------- Hydrate from GET /api/discord/roster ----------
async function hydrateRoster() {
  const syncPill = document.getElementById('roster-sync-pill')
  try {
    const res = await fetch('/api/discord/roster', { headers: { accept: 'application/json' } })
    if (!res.ok) return
    const data = await res.json()
    if (!data || !data.ok) return

    if (Array.isArray(data.families) && data.families.length) {
      state.families = data.families
    }
    if (Array.isArray(data.agents) && data.agents.length) {
      state.agents = data.agents
    }
    if (Array.isArray(data.inference_modes) && data.inference_modes.length) {
      state.inferenceModes = data.inference_modes
    }
    if (Array.isArray(data.hosted_credits) && data.hosted_credits.length) {
      state.hostedCredits = data.hosted_credits
    }

    if (data.honest_feedback_exchange) {
      const h = data.honest_feedback_exchange
      const hHead = document.getElementById('honest-headline')
      const hSum = document.getElementById('honest-summary')
      const storedList = document.getElementById('honest-stored-list')
      const neverList = document.getElementById('honest-never-list')
      if (hHead && h.headline) hHead.textContent = h.headline
      if (hSum && h.summary) hSum.textContent = h.summary
      if (storedList && Array.isArray(h.stored_fields) && h.stored_fields.length) {
        storedList.replaceChildren(...h.stored_fields.map((f) => el('li', '', String(f))))
      }
      if (neverList && Array.isArray(h.never_stored) && h.never_stored.length) {
        neverList.replaceChildren(...h.never_stored.map((f) => el('li', '', String(f))))
      }
    }

    if (data.awdiscord_cli) {
      const cli = data.awdiscord_cli
      const preview = document.getElementById('selfhost-cli-preview')
      if (preview) {
        const lines = [
          cli.install || 'pip install "awdiscord[gateway]"',
          cli.setup || 'awdiscord setup',
          cli.run || 'awdiscord run',
        ]
        if (Array.isArray(cli.slash_commands) && cli.slash_commands.length) {
          lines.push(`# Slash commands: ${cli.slash_commands.join(' · ')}`)
        }
        if (Array.isArray(cli.local_backends) && cli.local_backends.length) {
          lines.push(`# Local backends: ${cli.local_backends.join(' · ')}`)
        }
        preview.textContent = lines.join('\n')
      }
    }

    if (syncPill) {
      syncPill.textContent = `${state.agents.length} Live Forge Agents · /api/discord/roster`
    }

    renderFamilyFilters()
    renderRosterGrid()
    renderInferenceModes()
    renderCredits()
    renderSummary()
  } catch {
    // Static fallback already rendered cleanly.
  }
}

// ---------- Auth, My Servers & Owner Approval Queue ----------
const authGateBanner = document.getElementById('auth-gate-banner')
const authSignedInBar = document.getElementById('auth-signedin-bar')
const authUserLoginEl = document.getElementById('auth-user-login')
const authUserProviderEl = document.getElementById('auth-user-provider')
const authAdminBadgeEl = document.getElementById('auth-admin-badge')
const myServersSection = document.getElementById('my-servers-section')
const myServersTbody = document.getElementById('my-servers-tbody')
const btnRefreshMine = document.getElementById('btn-refresh-mine')
const ownerQueueSection = document.getElementById('owner-queue-section')
const ownerQueueTbody = document.getElementById('owner-queue-tbody')
const ownerApprovalNotesEl = document.getElementById('owner-approval-notes')
const btnRefreshQueue = document.getElementById('btn-refresh-queue')
const btnPlanSignin = document.getElementById('btn-plan-signin')

function renderAuthUI() {
  const signedIn = Boolean(state.user)
  if (authGateBanner) authGateBanner.hidden = signedIn
  if (authSignedInBar) authSignedInBar.hidden = !signedIn
  if (btnPlanSignin) btnPlanSignin.hidden = signedIn

  if (signedIn) {
    const login = state.user.login || state.user.name || 'member'
    const label = state.user.name && state.user.name !== login
      ? `${state.user.name} (@${login})`
      : `@${login}`
    if (authUserLoginEl) authUserLoginEl.textContent = label
    if (authUserProviderEl) authUserProviderEl.textContent = state.user.provider || 'aionyn'
    if (authAdminBadgeEl) authAdminBadgeEl.hidden = !state.canApprove
    if (myServersSection) myServersSection.hidden = false
    if (ownerQueueSection) ownerQueueSection.hidden = !state.canApprove

    if (!state.validatedServer) {
      const statusPill = document.getElementById('server-status-pill')
      if (statusPill) {
        statusPill.className = 'status-pill is-ok'
        statusPill.textContent = 'Signed In · Ready to Register'
      }
    }
  } else {
    if (myServersSection) myServersSection.hidden = true
    if (ownerQueueSection) ownerQueueSection.hidden = true
    if (!state.validatedServer) {
      const statusPill = document.getElementById('server-status-pill')
      if (statusPill) {
        statusPill.className = 'status-pill'
        statusPill.textContent = 'Sign-In Required to Register'
      }
    }
  }
}

function selectServerForInstall(srv) {
  if (!srv) return
  const nameEl = document.getElementById('f-server-name')
  const guildEl = document.getElementById('f-guild-id')
  const handleEl = document.getElementById('f-discord-handle')
  const inviteEl = document.getElementById('f-invite-url')
  const spaceEl = document.getElementById('f-openaw-space')
  const emailEl = document.getElementById('f-owner-email')
  const consentEl = document.getElementById('f-feedback-consent')

  if (nameEl && srv.server_name) nameEl.value = srv.server_name
  if (guildEl && srv.guild_id) guildEl.value = srv.guild_id
  if (handleEl) handleEl.value = srv.discord_handle || ''
  if (inviteEl) inviteEl.value = srv.invite_url || ''
  if (spaceEl) spaceEl.value = srv.openaw_space || ''
  if (emailEl && srv.owner_email !== undefined) emailEl.value = srv.owner_email || ''
  if (consentEl && typeof srv.feedback_consent === 'boolean') consentEl.checked = srv.feedback_consent

  setValidateError('')
  setPlanError('')
  renderValidationReceipt(srv)
  renderMyServers()
  showToast(`Selected ${srv.server_name || srv.guild_id} for Step 4 install plan`)
}

function renderMyServers() {
  if (!myServersTbody) return
  if (!state.myServers.length) {
    const tr = el('tr')
    const td = el('td', '', 'No Discord servers registered on this account yet. Submit your Guild ID above to request Free Aither approval.')
    td.colSpan = 5
    tr.appendChild(td)
    myServersTbody.replaceChildren(tr)
    return
  }

  myServersTbody.replaceChildren(
    ...state.myServers.map((srv) => {
      const meta = approvalBadgeMeta(srv.approval_status)
      const isSelected = Boolean(state.validatedServer && state.validatedServer.guild_id === srv.guild_id)
      const tr = el('tr')

      const nameTd = el('td')
      nameTd.appendChild(el('strong', '', srv.server_name || 'Unnamed Server'))
      const subParts = []
      if (srv.discord_handle) subParts.push(srv.discord_handle)
      if (srv.openaw_space) subParts.push(`space:${srv.openaw_space}`)
      if (subParts.length) {
        nameTd.appendChild(el('span', 'table-sub table-sub-mono', subParts.join(' · ')))
      }
      tr.appendChild(nameTd)

      tr.appendChild(el('td', 'mono-cell', srv.guild_id || '—'))
      tr.appendChild(el('td', 'mono-cell', srv.verification_code || '—'))

      const statusTd = el('td')
      statusTd.appendChild(el('span', meta.pillClass, meta.label))
      if (srv.approval_notes) {
        statusTd.appendChild(el('span', 'table-sub', `Note: ${srv.approval_notes}`))
      } else if (srv.approved_by && meta.status !== 'pending_approval') {
        statusTd.appendChild(el('span', 'table-sub', `Reviewed by @${srv.approved_by}`))
      }
      tr.appendChild(statusTd)

      const actionTd = el('td')
      const selectBtn = el(
        'button',
        isSelected ? 'btn btn-ok btn-sm' : 'btn btn-sm',
        isSelected ? 'Selected for Step 4' : 'Use in Step 4'
      )
      selectBtn.type = 'button'
      selectBtn.addEventListener('click', () => selectServerForInstall(srv))
      actionTd.appendChild(selectBtn)
      tr.appendChild(actionTd)

      return tr
    })
  )
}

async function loadMyServers() {
  if (!state.user) return null
  try {
    const res = await fetch('/api/discord/servers/mine', {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
    })
    if (res.status === 401) {
      state.user = null
      state.canApprove = false
      state.myServers = []
      renderAuthUI()
      return null
    }
    if (!res.ok) return null
    const data = await res.json()
    if (!data || !data.ok) return null

    if (data.user) {
      state.canApprove = Boolean(state.user.is_site_admin || data.user.is_site_admin || data.user.can_approve)
    }
    state.myServers = Array.isArray(data.servers) ? data.servers : []

    if (state.validatedServer) {
      const updated = state.myServers.find((s) => s.guild_id === state.validatedServer.guild_id)
      if (updated) {
        renderValidationReceipt({ ...state.validatedServer, ...updated })
      }
    }

    renderAuthUI()
    renderMyServers()
    return data
  } catch {
    return null
  }
}

function renderOwnerQueue() {
  if (!ownerQueueTbody) return
  if (!state.queueServers.length) {
    const tr = el('tr')
    const filterLabel = state.queueFilter === 'all' ? 'registered servers' : `${state.queueFilter.replace('_', ' ')} servers`
    const td = el('td', '', `No ${filterLabel} in the approval queue right now.`)
    td.colSpan = 5
    tr.appendChild(td)
    ownerQueueTbody.replaceChildren(tr)
    return
  }

  ownerQueueTbody.replaceChildren(
    ...state.queueServers.map((srv) => {
      const meta = approvalBadgeMeta(srv.approval_status)
      const tr = el('tr')

      const infoTd = el('td')
      infoTd.appendChild(el('strong', '', srv.server_name || 'Unnamed Server'))
      const ownerLine = [`@${srv.owner_login || 'unknown'}`]
      if (srv.openaw_space) ownerLine.push(`space:${srv.openaw_space}`)
      infoTd.appendChild(el('span', 'table-sub table-sub-mono', ownerLine.join(' · ')))
      tr.appendChild(infoTd)

      tr.appendChild(el('td', 'mono-cell', srv.guild_id || '—'))
      tr.appendChild(el('td', 'mono-cell', srv.discord_handle || '—'))

      const statusTd = el('td')
      statusTd.appendChild(el('span', meta.pillClass, meta.label))
      const auditParts = []
      if (srv.approved_by) auditParts.push(`by @${srv.approved_by}`)
      if (srv.approval_notes) auditParts.push(srv.approval_notes)
      if (auditParts.length) {
        statusTd.appendChild(el('span', 'table-sub', auditParts.join(' · ')))
      }
      tr.appendChild(statusTd)

      const actTd = el('td')
      const actWrap = el('div', 'queue-actions')

      const approveBtn = el(
        'button',
        'btn btn-ok btn-sm',
        meta.status === 'approved' ? 'Approved' : 'Approve Free Aither'
      )
      approveBtn.type = 'button'
      approveBtn.disabled = meta.status === 'approved'

      const rejectBtn = el(
        'button',
        'btn btn-danger-soft btn-sm',
        meta.status === 'rejected' ? 'Rejected' : 'Reject'
      )
      rejectBtn.type = 'button'
      rejectBtn.disabled = meta.status === 'rejected'

      approveBtn.addEventListener('click', () => {
        submitOwnerDecision(srv.guild_id, 'approve', srv.server_name, [approveBtn, rejectBtn])
      })
      rejectBtn.addEventListener('click', () => {
        submitOwnerDecision(srv.guild_id, 'reject', srv.server_name, [approveBtn, rejectBtn])
      })

      actWrap.appendChild(approveBtn)
      actWrap.appendChild(rejectBtn)
      actTd.appendChild(actWrap)
      tr.appendChild(actTd)

      return tr
    })
  )
}

async function loadOwnerQueue() {
  if (!state.canApprove) return
  try {
    const query = state.queueFilter && state.queueFilter !== 'all'
      ? `?approval_status=${encodeURIComponent(state.queueFilter)}`
      : ''
    const res = await fetch(`/api/discord/servers${query}`, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
    })
    if (!res.ok) {
      if (ownerQueueTbody) {
        const tr = el('tr')
        const td = el('td', '', `Unable to load approval queue (HTTP ${res.status}).`)
        td.colSpan = 5
        tr.appendChild(td)
        ownerQueueTbody.replaceChildren(tr)
      }
      return
    }
    const data = await res.json()
    state.queueServers = Array.isArray(data.servers) ? data.servers : []
    renderOwnerQueue()
  } catch {
    if (ownerQueueTbody) {
      const tr = el('tr')
      const td = el('td', '', 'Network error while loading owner approval queue.')
      td.colSpan = 5
      tr.appendChild(td)
      ownerQueueTbody.replaceChildren(tr)
    }
  }
}

async function submitOwnerDecision(guildId, action, serverName, buttons) {
  const notes = String(ownerApprovalNotesEl ? ownerApprovalNotesEl.value : '').trim()
  for (const b of buttons) b.disabled = true

  try {
    const res = await fetch(`/api/discord/servers/${encodeURIComponent(guildId)}/${action}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-openaw-csrf': '1',
      },
      credentials: 'same-origin',
      body: JSON.stringify(notes ? { notes } : {}),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) {
      const msg = data.message || data.error || `Owner decision failed (HTTP ${res.status})`
      showToast(msg)
      await loadOwnerQueue()
      return
    }

    if (ownerApprovalNotesEl && notes) ownerApprovalNotesEl.value = ''
    if (data.server && state.validatedServer && state.validatedServer.guild_id === guildId) {
      renderValidationReceipt({ ...state.validatedServer, ...data.server })
    }
    showToast(
      action === 'approve'
        ? `Approved Free Aither for ${serverName || guildId}`
        : `Rejected free hosted Aither for ${serverName || guildId}`
    )
    await Promise.all([loadOwnerQueue(), loadMyServers()])
  } catch {
    showToast('Network error while submitting owner decision')
    await loadOwnerQueue()
  }
}

async function hydrateAuthAndServers() {
  try {
    const res = await fetch('/api/me', {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
    })
    const me = res.ok ? await res.json().catch(() => ({})) : {}
    state.authLoaded = true
    state.user = me && me.user ? me.user : null
    state.canApprove = Boolean(state.user && state.user.is_site_admin)
    renderAuthUI()

    if (state.user) {
      await loadMyServers()
      if (state.canApprove) {
        await loadOwnerQueue()
      }
    }
  } catch {
    state.authLoaded = true
    state.user = null
    state.canApprove = false
    renderAuthUI()
  }
}

if (btnRefreshMine) {
  btnRefreshMine.addEventListener('click', async () => {
    await loadMyServers()
    showToast('Refreshed your registered servers')
  })
}

if (btnRefreshQueue) {
  btnRefreshQueue.addEventListener('click', async () => {
    await loadOwnerQueue()
    showToast('Refreshed owner approval queue')
  })
}

for (const qBtn of Array.from(document.querySelectorAll('.filter-pill[data-queue-filter]'))) {
  qBtn.addEventListener('click', async () => {
    state.queueFilter = qBtn.dataset.queueFilter || 'all'
    for (const other of Array.from(document.querySelectorAll('.filter-pill[data-queue-filter]'))) {
      const active = other === qBtn
      other.classList.toggle('is-active', active)
      other.setAttribute('aria-selected', String(active))
    }
    await loadOwnerQueue()
  })
}

// ---------- Step 1: Server Validation ----------
const validateForm = document.getElementById('server-validate-form')
const validateErr = document.getElementById('validate-error')
const btnFillDemo = document.getElementById('btn-fill-demo')
const btnValidateSubmit = document.getElementById('btn-validate-submit')

function renderErrorWithLogin(container, msg, loginUrl) {
  if (!container) return
  if (!msg) {
    container.hidden = true
    container.replaceChildren()
    return
  }
  container.replaceChildren(document.createTextNode(msg))
  if (loginUrl) {
    try {
      const u = new URL(loginUrl, window.location.origin)
      if (u.pathname === '/auth/aitherium/start') {
        const form = el('form', '')
        form.method = 'post'
        form.action = '/auth/aitherium/start'
        form.style.display = 'inline'
        form.style.marginLeft = '8px'
        const fields = {
          age18: 'yes',
          terms: 'yes',
          next: u.searchParams.get('next') || '/discord',
          screen_hint: u.searchParams.get('screen_hint') || 'signup',
        }
        for (const [k, v] of Object.entries(fields)) {
          const inp = document.createElement('input')
          inp.type = 'hidden'
          inp.name = k
          inp.value = v
          form.appendChild(inp)
        }
        const btn = el('button', 'btn btn-sm', 'Create / Sign In with Aionyn →')
        btn.type = 'submit'
        form.appendChild(btn)
        container.appendChild(form)
      } else if (u.protocol === 'http:' || u.protocol === 'https:') {
        const link = el('a', '', 'Create / Sign In with Aionyn →')
        link.href = u.href
        container.appendChild(link)
      }
    } catch (_) {}
  }
  container.hidden = false
}

function setValidateError(msg, loginUrl) {
  renderErrorWithLogin(validateErr, msg, loginUrl)
}

function readServerForm() {
  const nameEl = document.getElementById('f-server-name')
  const guildEl = document.getElementById('f-guild-id')
  const handleEl = document.getElementById('f-discord-handle')
  const inviteEl = document.getElementById('f-invite-url')
  const spaceEl = document.getElementById('f-openaw-space')
  const emailEl = document.getElementById('f-owner-email')
  const consentEl = document.getElementById('f-feedback-consent')

  return {
    server_name: String(nameEl ? nameEl.value : '').trim(),
    guild_id: String(guildEl ? guildEl.value : '').trim(),
    discord_handle: String(handleEl ? handleEl.value : '').trim(),
    invite_url: String(inviteEl ? inviteEl.value : '').trim(),
    openaw_space: String(spaceEl ? spaceEl.value : '').trim(),
    owner_email: String(emailEl ? emailEl.value : '').trim(),
    feedback_consent: consentEl ? Boolean(consentEl.checked) : true,
  }
}

function fillDemoGuild() {
  const nameEl = document.getElementById('f-server-name')
  const guildEl = document.getElementById('f-guild-id')
  const handleEl = document.getElementById('f-discord-handle')
  const inviteEl = document.getElementById('f-invite-url')
  const spaceEl = document.getElementById('f-openaw-space')
  if (nameEl && !nameEl.value.trim()) nameEl.value = DEMO_SERVER_NAME
  if (guildEl) guildEl.value = DEMO_GUILD_ID
  if (handleEl && !handleEl.value.trim() && state.user && state.user.login) {
    handleEl.value = `@${state.user.login}`
  }
  if (inviteEl && !inviteEl.value.trim()) inviteEl.value = 'https://discord.gg/aitherium'
  if (spaceEl && !spaceEl.value.trim()) spaceEl.value = 'openaw'
  setValidateError('')
}

function renderValidationReceipt(data) {
  state.validatedServer = data
  const meta = approvalBadgeMeta(data.approval_status)

  const card = document.getElementById('server-receipt-card')
  const emptyNote = document.getElementById('receipt-empty-note')
  const pop = document.getElementById('receipt-populated')
  const statusPill = document.getElementById('server-status-pill')
  const badge = document.getElementById('receipt-status-badge')
  const codeEl = document.getElementById('receipt-verify-code')
  const nameEl = document.getElementById('receipt-server-name')
  const guildEl = document.getElementById('receipt-guild-id')
  const approvalText = document.getElementById('receipt-approval-text')
  const unlockText = document.getElementById('receipt-unlock-text')
  const checklist = document.getElementById('receipt-checklist')

  if (card) {
    card.classList.remove('is-validated', 'is-pending', 'is-rejected')
    card.classList.add(meta.cardClass)
  }
  if (emptyNote) emptyNote.hidden = true
  if (pop) pop.hidden = false
  if (statusPill) {
    statusPill.className = meta.pillClass
    statusPill.textContent = `${meta.shortText} · ${data.guild_id}`
  }
  if (badge) {
    badge.className = meta.pillClass
    badge.textContent = meta.label
  }
  if (codeEl) codeEl.textContent = data.verification_code || 'oaw-verify-pending'
  if (nameEl) nameEl.textContent = data.server_name || '—'
  if (guildEl) guildEl.textContent = data.guild_id || '—'
  if (approvalText) {
    approvalText.className = meta.kvClass
    approvalText.textContent = meta.status
  }
  if (unlockText) {
    if (data.aither_free_unlocked || meta.status === 'approved') {
      unlockText.className = 'kv-v is-ok'
      unlockText.textContent = 'Unlocked ($0/mo Approved)'
    } else if (meta.status === 'rejected') {
      unlockText.className = 'kv-v is-danger'
      unlockText.textContent = 'Not Approved (Self-Host $0/mo)'
    } else {
      unlockText.className = 'kv-v is-accent'
      unlockText.textContent = 'Pending Owner Approval'
    }
  }

  if (checklist && Array.isArray(data.next_steps) && data.next_steps.length) {
    checklist.replaceChildren(
      ...data.next_steps.map((step, i) => {
        const li = el('li')
        li.appendChild(el('span', 'step-bullet', String(i + 1).padStart(2, '0')))
        li.appendChild(el('span', '', String(step)))
        return li
      })
    )
  }
}

async function submitServerValidation(payloadOverride) {
  setValidateError('')
  if (state.authLoaded && !state.user) {
    setValidateError(
      'Register and sign in with your Aionyn / openAW account before registering your Discord server.',
      AIONYN_SIGNUP_URL
    )
    if (authGateBanner) authGateBanner.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return null
  }

  const raw = payloadOverride || readServerForm()

  if (!raw.server_name || raw.server_name.length < 2) {
    setValidateError('Enter a Server Name (2 to 100 characters).')
    return null
  }
  if (!/^\d{17,20}$/.test(raw.guild_id)) {
    setValidateError('Discord Guild ID must be a 17–20 digit snowflake (or click "Fill Demo Guild ID").')
    return null
  }
  if (raw.discord_handle && raw.discord_handle.length > 64) {
    setValidateError('Discord handle must be 64 characters or fewer.')
    return null
  }
  if (raw.invite_url && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/\S+$/i.test(raw.invite_url)) {
    setValidateError('Invite URL must start with https://discord.gg/ or https://discord.com/invite/.')
    return null
  }
  if (raw.owner_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.owner_email)) {
    setValidateError('Enter a valid owner email or leave it blank.')
    return null
  }

  const body = {
    server_name: raw.server_name,
    guild_id: raw.guild_id,
    feedback_consent: raw.feedback_consent,
  }
  if (raw.discord_handle) body.discord_handle = raw.discord_handle
  if (raw.invite_url) body.invite_url = raw.invite_url
  if (raw.openaw_space) body.openaw_space = raw.openaw_space
  if (raw.owner_email) body.owner_email = raw.owner_email

  const prevLabel = btnValidateSubmit ? btnValidateSubmit.textContent : ''
  if (btnValidateSubmit) {
    btnValidateSubmit.disabled = true
    btnValidateSubmit.textContent = 'Registering server…'
  }

  try {
    const res = await fetch('/api/discord/servers/validate', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-openaw-csrf': '1',
      },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (res.status === 401) {
      state.user = null
      state.canApprove = false
      renderAuthUI()
      setValidateError(
        data.message || 'Register and sign in with your Aionyn / openAW account before registering your Discord server.',
        AIONYN_SIGNUP_URL
      )
      return null
    }
    if (!res.ok || !data.ok) {
      const msg = data.message || (typeof data.error === 'string' ? data.error : '') || `Registration failed (HTTP ${res.status}).`
      setValidateError(msg)
      return null
    }
    renderValidationReceipt(data)
    showToast(
      data.aither_free_unlocked
        ? `Server approved · Free Aither unlocked (${data.verification_code})`
        : `Registered for owner approval · ${data.verification_code}`
    )
    await loadMyServers()
    if (state.canApprove) await loadOwnerQueue()
    return data
  } catch {
    setValidateError('Network error while registering Discord server. Please try again.')
    return null
  } finally {
    if (btnValidateSubmit) {
      btnValidateSubmit.disabled = false
      btnValidateSubmit.textContent = prevLabel
    }
  }
}

if (btnFillDemo) {
  btnFillDemo.addEventListener('click', () => {
    fillDemoGuild()
    showToast('Demo Guild ID filled — ready to register')
  })
}

if (validateForm) {
  validateForm.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    await submitServerValidation()
  })
}

const btnCopyVerify = document.getElementById('btn-copy-verify')
if (btnCopyVerify) {
  btnCopyVerify.addEventListener('click', () => {
    const code = state.validatedServer && state.validatedServer.verification_code
      ? state.validatedServer.verification_code
      : (document.getElementById('receipt-verify-code')?.textContent || '')
    if (code) copyText(code, btnCopyVerify)
  })
}

// ---------- Step 4: Generate Install Plan ----------
const planErr = document.getElementById('plan-error')
const planPlaceholder = document.getElementById('plan-placeholder')
const planOutput = document.getElementById('plan-output')
const planStatusPill = document.getElementById('plan-status-pill')
const btnGenerateMain = document.getElementById('btn-generate-plan')
const btnGenerateSecondary = document.getElementById('btn-generate-plan-secondary')

function setPlanError(msg, loginUrl) {
  renderErrorWithLogin(planErr, msg, loginUrl)
}

function renderInstallPlan(data) {
  state.latestPlan = data

  const activationBanner = document.getElementById('plan-activation-banner')
  const activationTitle = document.getElementById('plan-activation-title')
  const activationPill = document.getElementById('plan-activation-pill')
  const activationNote = document.getElementById('plan-activation-note')
  const idEl = document.getElementById('plan-install-id')
  const guildEl = document.getElementById('plan-guild-id')
  const modeEl = document.getElementById('plan-mode-name')
  const totalEl = document.getElementById('plan-monthly-total')
  const skuList = document.getElementById('plan-sku-list')
  const cliPre = document.getElementById('plan-cli-pre')
  const envPre = document.getElementById('plan-env-pre')
  const slashPre = document.getElementById('plan-slash-pre')

  const totalUsd = data.pricing ? Number(data.pricing.total_monthly_usd || 0) : 0
  const activationStatus = String(data.activation_status || (data.aither_free_unlocked ? 'ready' : 'pending_owner_approval'))

  if (activationBanner && activationTitle && activationPill && activationNote) {
    if (activationStatus === 'ready') {
      activationBanner.className = 'activation-banner is-ready'
      activationTitle.textContent = 'APPROVED & READY · FREE AITHER UNLOCKED'
      activationPill.className = 'status-pill is-ok'
      activationPill.textContent = 'ready'
      activationNote.textContent = data.activation_note || 'Owner approved — free ($0/mo) hosted Aither and your selected agents are unlocked and ready to activate.'
    } else if (activationStatus === 'self_host_ready') {
      activationBanner.className = 'activation-banner is-selfhost'
      activationTitle.textContent = 'SELF-HOST READY IMMEDIATELY'
      activationPill.className = 'status-pill is-cyan'
      activationPill.textContent = 'self_host_ready'
      activationNote.textContent = data.activation_note || 'Self-hosted awdiscord works immediately on your own hardware at $0/mo inference cost.'
    } else {
      activationBanner.className = 'activation-banner is-pending'
      activationTitle.textContent = 'PENDING OWNER APPROVAL · SELF-HOST READY NOW'
      activationPill.className = 'status-pill is-accent'
      activationPill.textContent = activationStatus
      activationNote.textContent = data.activation_note || 'Install plan saved. Free ($0/mo) hosted Aither activates automatically once approved by an openAW owner; self-host awdiscord works right away.'
    }
  }

  if (idEl) idEl.textContent = data.install_id || 'inst_ready'
  if (guildEl) guildEl.textContent = data.guild_id || '—'
  if (modeEl) {
    modeEl.textContent = (data.inference_tier && data.inference_tier.name) || data.inference_mode || 'hosted_free'
  }
  if (totalEl) {
    totalEl.textContent = formatUsd(totalUsd)
    totalEl.className = 'kv-v ' + (totalUsd === 0 ? 'is-ok' : 'is-accent')
  }

  if (skuList) {
    const rows = []
    const agents = Array.isArray(data.agents) ? data.agents : []
    if (agents.includes('aither')) {
      const freeRow = el('div', 'sku-row is-free')
      const info = el('div', 'sku-info')
      info.appendChild(el('strong', '', 'Aither — Prime Spirit & Sovereign Architect'))
      info.appendChild(
        el(
          'span',
          '',
          data.aither_free_unlocked
            ? 'agent.aither.discord.free · Owner approved · Unlocked ($0/mo)'
            : 'agent.aither.discord.free · Free after openAW owner approval (Self-Host ready now)'
        )
      )
      freeRow.appendChild(info)
      const actions = el('div', 'sku-actions')
      actions.appendChild(
        el(
          'span',
          'sku-price is-free',
          data.aither_free_unlocked ? 'FREE · $0/mo' : 'FREE AFTER APPROVAL · $0/mo'
        )
      )
      freeRow.appendChild(actions)
      rows.push(freeRow)
    }

    if (data.inference_mode === 'self_host') {
      const shRow = el('div', 'sku-row is-free')
      const info = el('div', 'sku-info')
      info.appendChild(el('strong', '', 'Self-Host Bot & Local Inference (awdiscord)'))
      info.appendChild(el('span', '', 'Runs immediately on your local GPU / CPU — zero inference subscription'))
      shRow.appendChild(info)
      const actions = el('div', 'sku-actions')
      actions.appendChild(el('span', 'sku-price is-free', '$0/mo'))
      shRow.appendChild(actions)
      rows.push(shRow)
    }

    const paidSkus = Array.isArray(data.paid_skus) ? data.paid_skus : []
    for (const item of paidSkus) {
      const row = el('div', 'sku-row')
      const info = el('div', 'sku-info')
      info.appendChild(el('strong', '', `${item.name || item.sku} (${item.kind || 'sku'})`))
      info.appendChild(el('span', '', item.sku || ''))
      row.appendChild(info)

      const actions = el('div', 'sku-actions')
      actions.appendChild(el('span', 'sku-price', formatUsd(item.price_monthly_usd)))
      const shopHref = safeHttpUrl(item.shop_url, '')
      if (shopHref) {
        const link = el('a', 'btn btn-sm btn-primary', 'Checkout on AitherShop ↗')
        link.href = shopHref
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        actions.appendChild(link)
      }
      row.appendChild(actions)
      rows.push(row)
    }

    if (!rows.length) {
      const emptyRow = el('div', 'sku-row is-free')
      emptyRow.appendChild(el('span', '', 'No paid SKUs required — $0/mo total.'))
      rows.push(emptyRow)
    }

    skuList.replaceChildren(...rows)
  }

  const bundle = data.self_host_bundle || {}
  if (cliPre) {
    const cmds = Array.isArray(bundle.install_commands) && bundle.install_commands.length
      ? bundle.install_commands
      : ['pip install "awdiscord[gateway]"', 'awdiscord setup', 'awdiscord run']
    cliPre.textContent = cmds.join('\n')
  }
  if (envPre) {
    envPre.textContent = bundle.env_snippet || `AWDISCORD_GUILD_ID=${data.guild_id}\nAWDISCORD_AGENTS=${(data.agents || ['aither']).join(',')}`
  }
  if (slashPre) {
    const slash = Array.isArray(bundle.discord_slash_setup) && bundle.discord_slash_setup.length
      ? bundle.discord_slash_setup
      : ['/ask persona:aither Hello from openAW!', '/selfhost', '/model setup']
    slashPre.textContent = slash.join('\n')
  }

  if (planPlaceholder) planPlaceholder.hidden = true
  if (planOutput) planOutput.hidden = false
  if (planStatusPill) {
    if (activationStatus === 'ready') {
      planStatusPill.className = 'status-pill is-ok'
      planStatusPill.textContent = `Approved & Ready · ${formatUsd(totalUsd)}`
    } else if (activationStatus === 'self_host_ready') {
      planStatusPill.className = 'status-pill is-cyan'
      planStatusPill.textContent = `Self-Host Ready · ${formatUsd(totalUsd)}`
    } else {
      planStatusPill.className = 'status-pill is-accent'
      planStatusPill.textContent = `Pending Approval · ${formatUsd(totalUsd)}`
    }
  }
}

async function generateInstallPlan() {
  setPlanError('')

  if (state.authLoaded && !state.user) {
    setPlanError(
      'Sign in with your Aionyn / openAW account and register your Discord server in Step 1 before generating an install plan.',
      AIONYN_SIGNUP_URL
    )
    const stepPlan = document.getElementById('step-plan')
    if (stepPlan) stepPlan.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }

  let server = state.validatedServer
  const formVals = readServerForm()

  if (!server || (formVals.guild_id && formVals.guild_id !== server.guild_id)) {
    if (/^\d{17,20}$/.test(formVals.guild_id) && formVals.server_name.length >= 2) {
      server = await submitServerValidation(formVals)
      if (!server) {
        const step1 = document.getElementById('step-validate')
        if (step1) step1.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
    } else {
      setPlanError('Register your Discord Guild ID in Step 1 first (or select one of your registered servers in Step 1).')
      const step1 = document.getElementById('step-validate')
      if (step1) step1.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
  }

  const agents = getOrderedSelectedAgents().map((a) => a.id)
  if (!agents.length) {
    setPlanError('Select at least one agent in Step 2.')
    return
  }

  const consentEl = document.getElementById('f-feedback-consent')
  const feedbackOptIn = state.inferenceMode === 'self_host'
    ? Boolean(consentEl && consentEl.checked)
    : (consentEl ? Boolean(consentEl.checked) : true)

  const body = {
    agents,
    inference_mode: state.inferenceMode,
    feedback_ratings_opt_in: feedbackOptIn,
  }
  if (formVals.openaw_space) body.openaw_space = formVals.openaw_space

  const buttons = [btnGenerateMain, btnGenerateSecondary].filter(Boolean)
  const prevLabels = buttons.map((b) => b.textContent)
  for (const b of buttons) b.disabled = true
  if (btnGenerateMain) btnGenerateMain.textContent = 'Generating plan…'

  try {
    const res = await fetch(`/api/discord/servers/${encodeURIComponent(server.guild_id)}/install`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-openaw-csrf': '1',
      },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (res.status === 401) {
      state.user = null
      state.canApprove = false
      renderAuthUI()
      setPlanError(
        data.message || 'Sign in with your Aionyn / openAW account to generate your server install plan.',
        AIONYN_SIGNUP_URL
      )
      return
    }
    if (!res.ok || !data.ok) {
      const msg = data.message || (typeof data.error === 'string' ? data.error : '') || `Install plan failed (HTTP ${res.status}).`
      setPlanError(msg)
      return
    }
    renderInstallPlan(data)
    showToast(`Install plan generated (${agents.length} agent${agents.length === 1 ? '' : 's'})`)
    const stepPlan = document.getElementById('step-plan')
    if (stepPlan) stepPlan.scrollIntoView({ behavior: 'smooth', block: 'start' })
  } catch {
    setPlanError('Network error while generating install plan. Please try again.')
  } finally {
    buttons.forEach((b, idx) => {
      b.disabled = false
      b.textContent = prevLabels[idx]
    })
  }
}

if (btnGenerateMain) {
  btnGenerateMain.addEventListener('click', () => generateInstallPlan())
}
if (btnGenerateSecondary) {
  btnGenerateSecondary.addEventListener('click', () => generateInstallPlan())
}

const btnCopyCli = document.getElementById('btn-copy-cli')
const btnCopyEnv = document.getElementById('btn-copy-env')
const btnCopySlash = document.getElementById('btn-copy-slash')

if (btnCopyCli) {
  btnCopyCli.addEventListener('click', () => {
    const txt = document.getElementById('plan-cli-pre')?.textContent || ''
    if (txt) copyText(txt, btnCopyCli)
  })
}
if (btnCopyEnv) {
  btnCopyEnv.addEventListener('click', () => {
    const txt = document.getElementById('plan-env-pre')?.textContent || ''
    if (txt) copyText(txt, btnCopyEnv)
  })
}
if (btnCopySlash) {
  btnCopySlash.addEventListener('click', () => {
    const txt = document.getElementById('plan-slash-pre')?.textContent || ''
    if (txt) copyText(txt, btnCopySlash)
  })
}

// ---------- Preset Squad Buttons ----------
for (const btn of Array.from(document.querySelectorAll('.preset-btn[data-preset]'))) {
  btn.addEventListener('click', () => {
    const key = btn.dataset.preset
    const presetIds = PRESETS[key]
    if (!presetIds) return
    state.selectedAgents = new Set(presetIds)
    if (key === 'aither_free') {
      state.inferenceMode = 'hosted_free'
    }
    syncPresetHighlight()
    renderRosterGrid()
    renderInferenceModes()
    renderSummary()
    showToast(`Applied preset: ${presetIds.join(', ')}`)
  })
}

// ---------- Live Zero-PII Anonymized Feedback Demo Widget ----------
const btnRateUp = document.getElementById('btn-rate-up')
const btnRateDown = document.getElementById('btn-rate-down')
const feedbackJsonOut = document.getElementById('feedback-json-output')
const feedbackStatusPill = document.getElementById('feedback-status-pill')
const feedbackHint = document.getElementById('feedback-hint')

for (const tagBtn of Array.from(document.querySelectorAll('.tag-pill[data-feedback-tag]'))) {
  tagBtn.addEventListener('click', () => {
    state.feedbackTag = tagBtn.dataset.feedbackTag || 'helpful'
    for (const other of Array.from(document.querySelectorAll('.tag-pill[data-feedback-tag]'))) {
      other.classList.toggle('is-active', other === tagBtn)
    }
  })
}

async function sendAnonymousFeedback(rating) {
  if (btnRateUp) btnRateUp.disabled = true
  if (btnRateDown) btnRateDown.disabled = true

  const payload = {
    agent_id: 'aither',
    rating,
    inference_mode: state.inferenceMode,
    latency_bucket: 'fast',
    tag: state.feedbackTag,
  }

  try {
    const res = await fetch('/api/discord/feedback', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-openaw-csrf': '1',
      },
      body: JSON.stringify(payload),
    })
    const data = await res.json().catch(() => ({}))
    if (feedbackJsonOut) {
      feedbackJsonOut.textContent = JSON.stringify(data, null, 2)
      feedbackJsonOut.classList.toggle('is-verified', Boolean(res.ok && data.pii_stored === false))
    }
    if (res.ok && data.ok) {
      if (feedbackStatusPill) {
        feedbackStatusPill.className = 'status-pill is-ok'
        feedbackStatusPill.textContent = `recorded · pii_stored: ${String(data.pii_stored)}`
      }
      if (feedbackHint) {
        feedbackHint.textContent = `Logged anonymous "${rating}" rating — 0 user/guild IDs stored.`
      }
      showToast(`Anonymous ${rating === 'up' ? '👍' : '👎'} recorded · pii_stored: false`)
    } else {
      if (feedbackStatusPill) {
        feedbackStatusPill.className = 'status-pill is-danger'
        feedbackStatusPill.textContent = `HTTP ${res.status}`
      }
      if (feedbackHint) {
        feedbackHint.textContent = data.message || 'Feedback endpoint returned an error.'
      }
    }
  } catch {
    if (feedbackHint) feedbackHint.textContent = 'Network error while calling /api/discord/feedback.'
  } finally {
    if (btnRateUp) btnRateUp.disabled = false
    if (btnRateDown) btnRateDown.disabled = false
  }
}

if (btnRateUp) {
  btnRateUp.addEventListener('click', () => sendAnonymousFeedback('up'))
}
if (btnRateDown) {
  btnRateDown.addEventListener('click', () => sendAnonymousFeedback('down'))
}

// ---------- Initial Render + Live Hydration ----------
renderFamilyFilters()
renderRosterGrid()
renderInferenceModes()
renderCredits()
syncPresetHighlight()
renderSummary()
renderAuthUI()
hydrateRoster()
hydrateAuthAndServers()
