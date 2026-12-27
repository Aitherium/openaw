// openAW 5-Track Self-Select Onboarding Hub (/start)
// Strict CSP: external module, zero innerHTML, zero inline handlers.

const TRACK_IDS = ['zero-code', 'smb', 'partner', 'builder', 'cto']
const STORAGE_KEY = 'openaw_start_progress_v1'

const tabs = Array.from(document.querySelectorAll('.track-tab'))
const panels = Array.from(document.querySelectorAll('.track-panel[data-track]'))
const toastEl = document.getElementById('toast')
let toastTimer = null

function showToast(msg) {
  if (!toastEl) return
  toastEl.textContent = msg
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toastEl.hidden = true }, 2200)
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveProgress(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Storage unavailable (private browsing); UI state still updates in-memory.
  }
}

function updateTrackCounters() {
  for (const id of TRACK_IDS) {
    const panel = document.getElementById(`panel-${id}`)
    const pill = document.querySelector(`[data-progress-for="${id}"]`)
    if (!panel || !pill) continue
    const boxes = Array.from(panel.querySelectorAll('input[type="checkbox"][data-step]'))
    const done = boxes.filter((b) => b.checked).length
    pill.textContent = `${done} / ${boxes.length} complete`
    pill.classList.toggle('is-done', done > 0 && done === boxes.length)
  }
  const teSection = document.getElementById('task-engineering-stack')
  const tePill = document.querySelector('[data-progress-for="task-engineering"]')
  if (teSection && tePill) {
    const boxes = Array.from(teSection.querySelectorAll('input[type="checkbox"][data-step]'))
    const done = boxes.filter((b) => b.checked).length
    tePill.textContent = `${done} / ${boxes.length} complete`
    tePill.classList.toggle('is-done', done > 0 && done === boxes.length)
  }
}

function selectTrack(trackId, { pushHash = true } = {}) {
  const id = TRACK_IDS.includes(trackId) ? trackId : TRACK_IDS[0]
  for (const tab of tabs) {
    const active = tab.dataset.track === id
    tab.classList.toggle('is-active', active)
    tab.setAttribute('aria-selected', active ? 'true' : 'false')
    tab.tabIndex = active ? 0 : -1
  }
  for (const panel of panels) {
    if (!panel.dataset || !panel.dataset.track) continue
    panel.hidden = panel.dataset.track !== id
  }
  if (pushHash && window.location.hash !== `#track=${id}`) {
    history.replaceState(null, '', `#track=${id}`)
  }
}

function initialTrackFromUrl() {
  const params = new URLSearchParams(window.location.search)
  const q = params.get('track')
  if (q && TRACK_IDS.includes(q)) return q
  const h = (window.location.hash || '').replace(/^#/, '')
  const m = h.match(/^track=([a-z-]+)$/)
  if (m && TRACK_IDS.includes(m[1])) return m[1]
  if (TRACK_IDS.includes(h)) return h
  return TRACK_IDS[0]
}

// Tab click + keyboard arrow support
tabs.forEach((tab, idx) => {
  tab.addEventListener('click', () => selectTrack(tab.dataset.track))
  tab.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
      ev.preventDefault()
      const next = tabs[(idx + 1) % tabs.length]
      selectTrack(next.dataset.track)
      next.focus()
    } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length]
      selectTrack(prev.dataset.track)
      prev.focus()
    }
  })
})

window.addEventListener('hashchange', () => {
  selectTrack(initialTrackFromUrl(), { pushHash: false })
})

// Restore & persist checklist progress
const progress = loadProgress()
for (const box of document.querySelectorAll('input[type="checkbox"][data-step]')) {
  const key = box.dataset.step
  box.checked = Boolean(progress[key])
  box.addEventListener('change', () => {
    progress[key] = box.checked
    saveProgress(progress)
    updateTrackCounters()
  })
}

// Copy buttons for 1-liners and prompts
for (const btn of document.querySelectorAll('.copy-btn[data-copy]')) {
  btn.addEventListener('click', async () => {
    const text = btn.dataset.copy || ''
    const original = btn.textContent
    try {
      await navigator.clipboard.writeText(text)
      btn.textContent = 'Copied'
      showToast('Copied to clipboard')
    } catch {
      btn.textContent = 'Select & Copy'
      showToast('Clipboard blocked — copy from the code box')
    }
    setTimeout(() => { btn.textContent = original }, 1600)
  })
}

selectTrack(initialTrackFromUrl(), { pushHash: false })
updateTrackCounters()
