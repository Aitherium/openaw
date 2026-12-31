// Search over the openAW directory and feeds — pure, so it can be tested in
// node without a browser. Every token of the query must appear somewhere in the
// document (AND, not OR): "awdk release" should not return every awdk update.

const WORDS = /[a-z0-9][a-z0-9+#._-]*/g

/** Lowercased tokens of length > 1, de-duplicated, order kept. */
export function tokens(query) {
  const seen = new Set()
  for (const m of String(query || '').toLowerCase().match(WORDS) || []) {
    if (m.length > 1) seen.add(m)
  }
  return [...seen]
}

function freshness(iso, now) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 0
  const days = Math.max(0, (now - t) / 86400000)
  return Math.max(0, 2 - days / 90) // a recent update barely outranks an old one
}

/** docs: [{title, text, href, date?, kind?}] -> the docs that match, best first. */
export function rankDocs(docs, query, now = Date.now()) {
  const toks = tokens(query)
  if (!toks.length) return []
  const scored = []
  for (const doc of docs || []) {
    if (!doc || typeof doc !== 'object') continue
    const title = String(doc.title || '').toLowerCase()
    const body = `${doc.text || ''} ${doc.tagline || ''} ${doc.search || ''} ${doc.kind || ''}`.toLowerCase()
    let score = 0
    let matched = 0
    for (const t of toks) {
      const inTitle = title.includes(t)
      const inBody = body.includes(t)
      if (!inTitle && !inBody) break
      matched += 1
      if (inTitle) score += 6 + (title.startsWith(t) ? 3 : 0)
      if (inBody) score += 2
    }
    if (matched !== toks.length) continue
    score += freshness(doc.date, now)
    scored.push({ doc, score })
  }
  scored.sort((a, b) =>
    b.score - a.score ||
    String(b.doc.date || '').localeCompare(String(a.doc.date || '')) ||
    String(a.doc.title || '').localeCompare(String(b.doc.title || '')))
  return scored.map((s) => s.doc)
}

/** Presentation cap: show n, report the real total. Never drops the rest. */
export function cap(list, n = 5) {
  const all = list || []
  return { shown: all.slice(0, n), more: Math.max(0, all.length - n), total: all.length }
}

/** "+N more" label; kept beside cap() so the wording is tested with the maths. */
export function moreLabel(n) {
  return n > 0 ? `+${n} more` : ''
}
