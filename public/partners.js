// openAW Aither Field Partners & SMB Field Kit Hub (/partners)
// Strict CSP: external ES module, zero innerHTML from untrusted strings, zero inline handlers.

const toastEl = document.getElementById('toast')
let toastTimer = null

function showToast(msg) {
  if (!toastEl) return
  toastEl.textContent = msg
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastEl.hidden = true
  }, 2200)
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

document.addEventListener('click', (ev) => {
  const btn = ev.target instanceof Element ? ev.target.closest('[data-copy]') : null
  if (!btn) return
  const text = btn.getAttribute('data-copy') || ''
  if (text) copyText(text, btn)
})

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

// ---------- 1. Dynamic hydration from GET /api/partners/kit ----------
function renderPackCard(pack) {
  const card = el('article', 'pack-card')
  card.dataset.packId = pack.id || ''

  const top = el('div', 'pack-top')
  top.appendChild(el('span', 'pack-id', pack.id || ''))
  const badges = el('div', 'pack-badges')
  const egressBytes = typeof pack.cloud_egress_bytes === 'number' ? pack.cloud_egress_bytes : 0
  badges.appendChild(el('span', 'status-pill is-ok', `${egressBytes} B Cloud`))
  badges.appendChild(el('span', 'status-pill is-accent', `${pack.receipt_format || '.anb'} Notebook`))
  top.appendChild(badges)
  card.appendChild(top)

  card.appendChild(el('h3', '', pack.title || pack.id))
  card.appendChild(el('p', 'pack-tagline', pack.tagline || ''))

  if (pack.decision_card_gate) {
    const gate = el('div', 'pack-gate')
    gate.appendChild(el('span', '', 'awdesk Approval Gate'))
    gate.appendChild(document.createTextNode(pack.decision_card_gate))
    card.appendChild(gate)
  }

  if (Array.isArray(pack.target_verticals) && pack.target_verticals.length) {
    const vWrap = el('div', 'vertical-tags')
    for (const v of pack.target_verticals) {
      vWrap.appendChild(el('span', 'vtag', String(v)))
    }
    card.appendChild(vWrap)
  }

  const installCmd = pack.install_cmd || `([ -d ./awpack ] || git clone --depth 1 https://github.com/Aitherium/awpack.git) && adk pack install ./awpack/packs/${pack.id} && adk pack enable ${pack.id}`
  const cmdRow = el('div', 'cmd-row')
  cmdRow.appendChild(el('code', '', installCmd))
  const copyBtn = el('button', 'copy-btn', 'Copy')
  copyBtn.type = 'button'
  copyBtn.setAttribute('data-copy', installCmd)
  cmdRow.appendChild(copyBtn)
  card.appendChild(cmdRow)

  const meta = el('div', 'pack-meta')
  meta.appendChild(el('span', '', pack.notebook || `awpack/packs/${pack.id}/notebooks/`))
  meta.appendChild(el('span', '', 'Apache-2.0'))
  card.appendChild(meta)

  return card
}

async function hydratePartnerKit() {
  const pill = document.getElementById('kit-sync-pill')
  const grid = document.getElementById('kit-grid')
  try {
    const res = await fetch('/api/partners/kit', { headers: { accept: 'application/json' } })
    if (!res.ok) return
    const data = await res.json()
    if (!data || !data.ok) return

    if (grid && Array.isArray(data.smb_packs) && data.smb_packs.length) {
      grid.replaceChildren(...data.smb_packs.map(renderPackCard))
      if (pill) {
        pill.textContent = `${data.smb_packs.length} Live Packs · /api/partners/kit`
      }
    }

    if (data.platform_integrations) {
      const sb = data.platform_integrations.shadowbroker
      const sbList = document.getElementById('sb-highlights')
      if (sb && sbList && Array.isArray(sb.highlights) && sb.highlights.length) {
        sbList.replaceChildren(...sb.highlights.map((h) => el('li', '', String(h))))
      }
      const az = data.platform_integrations.awzeal_plane1
      const azList = document.getElementById('awzeal-highlights')
      if (az && azList && Array.isArray(az.highlights) && az.highlights.length) {
        azList.replaceChildren(...az.highlights.map((h) => el('li', '', String(h))))
      }
    }
  } catch {
    // Static fallback remains cleanly visible on offline or preview boot.
  }
}

// ---------- 2. Interactive Live Proof Widget (awdesk Decision Card -> .anb Receipt) ----------
const SCENARIOS = {
  invoice: {
    id: 'invoice',
    packId: 'smb-invoicing',
    notebook: 'awpack/packs/smb-invoicing/notebooks/invoice_triage_workflow.anb',
    title: 'Invoice #INV-2048 — Duplicate Line Item Flagged',
    summary: 'Local triage parsed Pacific Mechanical Supply PDF and detected a duplicate $2,410.00 compressor labor line before accounting CSV export.',
    alert: 'Anomaly Gate: Duplicate line item removed in staged export ($4,820.00 -> $2,410.00). Click Approve to write local CSV or Reject to hold.',
    model: 'awzeal / bonsai-27b (127.0.0.1)',
    target: '~/.aither/smb/invoicing/approved_ledger.csv',
    latencyMs: 38,
    payload: {
      invoice_id: 'INV-2048',
      vendor: 'Pacific Mechanical Supply',
      raw_total_usd: 4820.0,
      verified_total_usd: 2410.0,
      anomalies: ['DUPLICATE_LINE_ITEM: Compressor Overhaul Labor ($2,410.00)'],
      proposed_action: 'append_local_accounting_csv',
    },
    approvedOutcome: 'Wrote verified line items ($2,410.00) to ~/.aither/smb/invoicing/approved_ledger.csv; quarantined duplicate line for vendor credit.',
    rejectedOutcome: 'Halted CSV export; invoice #INV-2048 moved to manual_review queue with zero downstream writes.',
  },
  order: {
    id: 'order',
    packId: 'smb-order-intake',
    notebook: 'awpack/packs/smb-order-intake/notebooks/order_intake_workflow.anb',
    title: 'Inbound Quote #Q-8814 — Commercial HVAC Retrofit',
    summary: 'Extracted 6 line items and site delivery constraints from an inbound customer PDF email into structured JSON for local ERP intake.',
    alert: 'Order Gate: Confirm SKU pricing ($18,450.00 net-30) and delivery window before writing local ERP order CSV.',
    model: 'awzeal / bonsai-27b (127.0.0.1)',
    target: '~/.aither/smb/order-intake/erp_orders.csv',
    latencyMs: 42,
    payload: {
      quote_id: 'Q-8814',
      customer: 'Bayside Cold Storage Pty Ltd',
      line_items: 6,
      subtotal_usd: 18450.0,
      delivery_window: '2026-12-09 07:00–11:00 local',
      proposed_action: 'export_structured_erp_order',
    },
    approvedOutcome: 'Exported structured order Q-8814 ($18,450.00) to ~/.aither/smb/order-intake/erp_orders.csv and logged local intake ticket.',
    rejectedOutcome: 'Held order Q-8814 in pending_clarification; no ERP record or customer confirmation emitted.',
  },
  followup: {
    id: 'followup',
    packId: 'smb-customer-followup',
    notebook: 'awpack/packs/smb-customer-followup/notebooks/customer_followup_workflow.anb',
    title: '14-Day Stale Lead — Northside Facilities Group',
    summary: 'Scheduled awrise sweep identified an unanswered maintenance proposal from 14 days ago and drafted a concise check-in with two local calendar slots.',
    alert: 'Outbound Gate: Nothing sends without your click. Review draft message and calendar slots before queueing outbound email.',
    model: 'awzeal / bonsai-27b (127.0.0.1)',
    target: 'local-mail-outbox + SalesCompel CRM',
    latencyMs: 31,
    payload: {
      lead_id: 'LD-4419',
      account: 'Northside Facilities Group',
      days_idle: 14,
      proposed_slots: ['Thu 10:30 local', 'Fri 14:00 local'],
      draft_subject: 'Quick check-in on Q4 preventative maintenance quote',
      proposed_action: 'queue_outbound_followup_and_crm_log',
    },
    approvedOutcome: 'Approved follow-up queued to local mail transport and recorded in local SalesCompel CRM timeline.',
    rejectedOutcome: 'Suppressed follow-up for Northside Facilities Group; marked snoozed 7 days with zero outbound messages sent.',
  },
}

let activeScenarioKey = 'invoice'
let latestAnbJson = ''

async function sha256Hex(str) {
  try {
    if (globalThis.crypto && globalThis.crypto.subtle) {
      const bytes = new TextEncoder().encode(str)
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    }
  } catch {
    // Fall through to deterministic fallback hash when subtle crypto is unavailable.
  }
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4)
}

function buildAnbDraft(sc, decision) {
  const decided = decision === 'approved' || decision === 'rejected'
  return {
    schema: 'aither.anb/v1',
    notebook: sc.notebook,
    pack_id: sc.packId,
    decision_card: {
      gate: 'awdesk.human_confirm',
      state: decided ? decision : 'pending_click',
      operator: decided ? 'owner@local-workstation' : null,
      decided_at: decided ? new Date().toISOString() : null,
    },
    runtime: {
      engine: 'awzeal-plane1',
      model_attribution: sc.model,
      awwall_policy: 'fail-closed-local',
      external_cloud_egress_bytes: 0,
      execution_ms: decided ? sc.latencyMs : 0,
    },
    input_artifact: sc.payload,
    outcome: decision === 'approved'
      ? sc.approvedOutcome
      : decision === 'rejected'
        ? sc.rejectedOutcome
        : 'Awaiting explicit operator click on awdesk Decision Card — zero side effects executed.',
  }
}

async function renderProofState(decision = 'pending') {
  const sc = SCENARIOS[activeScenarioKey] || SCENARIOS.invoice

  const dcTitle = document.getElementById('dc-title')
  const dcSummary = document.getElementById('dc-summary')
  const dcAlert = document.getElementById('dc-alert')
  const dcPack = document.getElementById('dc-pack')
  const dcModel = document.getElementById('dc-model')
  const dcTarget = document.getElementById('dc-target')
  const dcPayload = document.getElementById('dc-payload')
  const dcPill = document.getElementById('dc-status-pill')

  const anbPill = document.getElementById('anb-status-pill')
  const anbEgress = document.getElementById('anb-egress')
  const anbDecision = document.getElementById('anb-decision')
  const anbLatency = document.getElementById('anb-latency')
  const anbOutput = document.getElementById('anb-output')
  const anbHash = document.getElementById('anb-hash')

  if (dcTitle) dcTitle.textContent = sc.title
  if (dcSummary) dcSummary.textContent = sc.summary
  if (dcAlert) dcAlert.textContent = sc.alert
  if (dcPack) dcPack.textContent = sc.packId
  if (dcModel) dcModel.textContent = sc.model
  if (dcTarget) dcTarget.textContent = sc.target
  if (dcPayload) dcPayload.textContent = JSON.stringify(sc.payload, null, 2)

  if (dcPill) {
    dcPill.className = 'status-pill ' + (decision === 'approved' ? 'is-ok' : decision === 'rejected' ? 'is-danger' : 'is-accent')
    dcPill.textContent = decision === 'approved' ? 'APPROVED · EXECUTED' : decision === 'rejected' ? 'REJECTED · HALTED' : 'AWAITING CLICK'
  }

  const record = buildAnbDraft(sc, decision)
  const canonical = JSON.stringify(record)
  const digest = decision === 'pending' ? null : await sha256Hex(canonical)

  const displayObj = digest
    ? { ...record, receipt_sha256: digest }
    : { ...record, receipt_sha256: null }

  latestAnbJson = JSON.stringify(displayObj, null, 2)

  if (anbOutput) anbOutput.textContent = latestAnbJson
  if (anbEgress) anbEgress.textContent = '0 B sent'
  if (anbDecision) anbDecision.textContent = decision === 'pending' ? 'pending_click' : decision
  if (anbLatency) anbLatency.textContent = decision === 'pending' ? '—' : `${sc.latencyMs} ms local`

  if (anbPill) {
    anbPill.className = 'status-pill ' + (decision === 'approved' ? 'is-ok' : decision === 'rejected' ? 'is-danger' : '')
    anbPill.textContent = decision === 'approved' ? 'SEALED · REPLAYABLE' : decision === 'rejected' ? 'SEALED · HALTED' : 'UNSEALED DRAFT'
  }
  if (anbHash) {
    anbHash.textContent = digest || 'awaiting operator decision…'
  }
}

const scenarioTabs = Array.from(document.querySelectorAll('.scenario-tab[data-scenario]'))
for (const tab of scenarioTabs) {
  tab.addEventListener('click', () => {
    const key = tab.dataset.scenario || 'invoice'
    activeScenarioKey = SCENARIOS[key] ? key : 'invoice'
    for (const t of scenarioTabs) {
      const on = t.dataset.scenario === activeScenarioKey
      t.classList.toggle('is-active', on)
      t.setAttribute('aria-selected', String(on))
    }
    renderProofState('pending')
  })
}

const btnApprove = document.getElementById('btn-approve')
const btnReject = document.getElementById('btn-reject')
const btnResetDemo = document.getElementById('btn-reset-demo')
const btnCopyAnb = document.getElementById('btn-copy-anb')

if (btnApprove) {
  btnApprove.addEventListener('click', async () => {
    await renderProofState('approved')
    showToast('Approved — SHA-256 .anb receipt sealed (0 B cloud egress)')
  })
}
if (btnReject) {
  btnReject.addEventListener('click', async () => {
    await renderProofState('rejected')
    showToast('Rejected — action halted and sealed in .anb receipt')
  })
}
if (btnResetDemo) {
  btnResetDemo.addEventListener('click', () => {
    renderProofState('pending')
  })
}
if (btnCopyAnb) {
  btnCopyAnb.addEventListener('click', () => {
    if (latestAnbJson) copyText(latestAnbJson, btnCopyAnb)
  })
}

// ---------- 3. Founding Field Partner Intake Form -> POST /api/partners/apply ----------
const form = document.getElementById('partner-apply-form')
const formWrap = document.getElementById('apply-form-wrap')
const errBox = document.getElementById('apply-error')
const receiptBox = document.getElementById('apply-receipt')
const submitBtn = document.getElementById('btn-apply-submit')
const anotherBtn = document.getElementById('btn-apply-another')

function setFormError(msg) {
  if (!errBox) return
  if (!msg) {
    errBox.hidden = true
    errBox.textContent = ''
    return
  }
  errBox.textContent = msg
  errBox.hidden = false
}

function validateApplyPayload(payload) {
  if (!payload.name || payload.name.length < 2) return 'Please enter your full name (at least 2 characters).'
  if (!payload.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) return 'Please enter a valid work email address.'
  if (!payload.company || payload.company.length < 1) return 'Please enter your company or practice name.'
  if (!payload.region || payload.region.length < 2) return 'Please enter your region or country (e.g. Austin, US or Sydney, AU).'
  if (!['consultant', 'msp', 'agency', 'smb_owner', 'enterprise'].includes(payload.role)) return 'Please choose a valid partner role.'
  if (payload.website && !/^https?:\/\/\S+$/i.test(payload.website)) return 'Website must start with https:// or http://.'
  return null
}

if (form) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    setFormError('')

    const fd = new FormData(form)
    const verticalsRaw = String(fd.get('verticals') || '').trim()
    const verticals = verticalsRaw
      ? verticalsRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12)
      : []

    const payload = {
      name: String(fd.get('name') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      company: String(fd.get('company') || '').trim(),
      region: String(fd.get('region') || '').trim(),
      role: String(fd.get('role') || '').trim(),
      monthly_clients: String(fd.get('monthly_clients') || '').trim(),
      verticals,
      website: String(fd.get('website') || '').trim(),
      notes: String(fd.get('notes') || '').trim(),
    }

    const clientErr = validateApplyPayload(payload)
    if (clientErr) {
      setFormError(clientErr)
      return
    }

    const originalLabel = submitBtn ? submitBtn.textContent : ''
    if (submitBtn) {
      submitBtn.disabled = true
      submitBtn.textContent = 'Submitting application…'
    }

    try {
      const res = await fetch('/api/partners/apply', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        const msg = (data && data.error && (data.error.message || (typeof data.error === 'string' ? data.error : '')))
          || `Submission failed (HTTP ${res.status}). Please check your entries and try again.`
        setFormError(msg)
        return
      }

      const idEl = document.getElementById('receipt-app-id')
      const statusEl = document.getElementById('receipt-status')
      const timeEl = document.getElementById('receipt-time')
      const stepsEl = document.getElementById('receipt-next-steps')

      if (idEl) idEl.textContent = data.application_id || 'pa_received'
      if (statusEl) statusEl.textContent = data.status || 'received'
      if (timeEl) timeEl.textContent = data.created_at || new Date().toISOString()

      const steps = Array.isArray(data.next_steps) && data.next_steps.length
        ? data.next_steps
        : [
            'Install awdk and verify your local workstation with adk doctor.',
            'Enable the 5 SMB Field Kit packs locally and run a live awdesk Decision Card test.',
            'Review multi-tenant white-label room setup at https://developer.aitherium.com/partners.',
          ]
      if (stepsEl) {
        stepsEl.replaceChildren(...steps.map((s) => el('li', '', String(s))))
      }

      if (formWrap) formWrap.hidden = true
      if (receiptBox) receiptBox.hidden = false
      showToast(`Application ${data.application_id || ''} recorded`)
    } catch {
      setFormError('Network error while submitting application. Please try again.')
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false
        submitBtn.textContent = originalLabel
      }
    }
  })
}

if (anotherBtn) {
  anotherBtn.addEventListener('click', () => {
    if (form) form.reset()
    setFormError('')
    if (receiptBox) receiptBox.hidden = true
    if (formWrap) formWrap.hidden = false
  })
}

hydratePartnerKit()
renderProofState('pending')
