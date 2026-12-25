// openAW 5-Track Self-Select Onboarding Hub (/start)
// Strict CSP: external module, zero innerHTML, zero inline handlers.

export const TRACK_IDS = ['zero-code', 'smb', 'partner', 'builder', 'cto']
const STORAGE_KEY = 'openaw_start_progress_v1'

export function initialTrackFromUrl(win = typeof window !== 'undefined' ? window : null) {
  if (!win || !win.location) return TRACK_IDS[0]
  const params = new URLSearchParams(win.location.search || '')
  const q = params.get('track')
  if (q && TRACK_IDS.includes(q)) return q
  const h = (win.location.hash || '').replace(/^#/, '')
  const m = h.match(/^track=([a-z-]+)$/)
  if (m && TRACK_IDS.includes(m[1])) return m[1]
  if (TRACK_IDS.includes(h)) return h
  return TRACK_IDS[0]
}

export function initStartHub(doc = document, win = window) {
  const tabs = Array.from(doc.querySelectorAll('.track-tab[data-track]'))
    .filter((t) => t.dataset && TRACK_IDS.includes(t.dataset.track))
  const panels = Array.from(doc.querySelectorAll('.track-panel[data-track]'))
  const toastEl = doc.getElementById('toast')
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
      const storage = win && win.localStorage
      const raw = storage ? storage.getItem(STORAGE_KEY) : null
      const parsed = raw ? JSON.parse(raw) : {}
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }

  function saveProgress(map) {
    try {
      if (win && win.localStorage) {
        win.localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
      }
    } catch {
      // Storage unavailable (private browsing); UI state still updates in-memory.
    }
  }

  function updateTrackCounters() {
    for (const id of TRACK_IDS) {
      const panel = doc.getElementById(`panel-${id}`)
      const pill = doc.querySelector ? doc.querySelector(`[data-progress-for="${id}"]`) : null
      if (!panel || !pill) continue
      const boxes = Array.from(panel.querySelectorAll('input[type="checkbox"][data-step]'))
      const done = boxes.filter((b) => b.checked).length
      pill.textContent = `${done} / ${boxes.length} complete`
      pill.classList.toggle('is-done', done > 0 && done === boxes.length)
    }
  }

  function selectTrack(trackId, { pushHash = true } = {}) {
    const id = TRACK_IDS.includes(trackId) ? trackId : TRACK_IDS[0]
    for (const tab of tabs) {
      if (!tab.dataset || !tab.dataset.track) continue
      const active = tab.dataset.track === id
      tab.classList.toggle('is-active', active)
      tab.setAttribute('aria-selected', active ? 'true' : 'false')
      tab.tabIndex = active ? 0 : -1
    }
    for (const panel of panels) {
      if (!panel.dataset || !panel.dataset.track) continue
      panel.hidden = panel.dataset.track !== id
    }
    if (pushHash && win && win.location && win.location.hash !== `#track=${id}` && win.history && typeof win.history.replaceState === 'function') {
      win.history.replaceState(null, '', `#track=${id}`)
    }
    return id
  }

  // Tab click + keyboard arrow support
  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => selectTrack(tab.dataset.track))
    tab.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
        ev.preventDefault()
        const next = tabs[(idx + 1) % tabs.length]
        selectTrack(next.dataset.track)
        if (typeof next.focus === 'function') next.focus()
      } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
        ev.preventDefault()
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length]
        selectTrack(prev.dataset.track)
        if (typeof prev.focus === 'function') prev.focus()
      }
    })
  })

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('hashchange', () => {
      selectTrack(initialTrackFromUrl(win), { pushHash: false })
    })
  }

  // Restore & persist checklist progress
  const progress = loadProgress()
  for (const box of doc.querySelectorAll('input[type="checkbox"][data-step]')) {
    const key = box.dataset.step
    box.checked = Boolean(progress[key])
    box.addEventListener('change', () => {
      progress[key] = box.checked
      saveProgress(progress)
      updateTrackCounters()
    })
  }

  // Copy buttons for 1-liners and prompts
  for (const btn of doc.querySelectorAll('.copy-btn[data-copy]')) {
    btn.addEventListener('click', async () => {
      const text = btn.dataset.copy || ''
      const original = btn.textContent
      try {
        await win.navigator.clipboard.writeText(text)
        btn.textContent = 'Copied'
        showToast('Copied to clipboard')
      } catch {
        btn.textContent = 'Select & Copy'
        showToast('Clipboard blocked — copy from the code box')
      }
      setTimeout(() => { btn.textContent = original }, 1600)
    })
  }

  const activeTrack = selectTrack(initialTrackFromUrl(win), { pushHash: false })
  updateTrackCounters()
  return { selectTrack, updateTrackCounters, activeTrack, tabs, panels }
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && !globalThis.__OPENAW_START_NO_AUTO_INIT__) {
  initStartHub(document, window)
}
