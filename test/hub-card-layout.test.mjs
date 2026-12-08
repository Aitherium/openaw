import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PUB = path.resolve(__dirname, '..', 'public')

test('hub-card CSS prevents long project titles and s/<slug> badges from overflowing sibling cards', () => {
  const css = fs.readFileSync(path.join(PUB, 'app.css'), 'utf8')
  const cardMatch = css.match(/\.hub-card\{([^}]+)\}/)
  assert.ok(cardMatch, '.hub-card rule missing')
  assert.match(cardMatch[1], /min-width:\s*0/)
  assert.match(cardMatch[1], /overflow:\s*hidden/)
  assert.match(cardMatch[1], /max-width:\s*100%/)

  const topMatch = css.match(/\.hub-card-top\{([^}]+)\}/)
  assert.ok(topMatch, '.hub-card-top rule missing')
  assert.match(topMatch[1], /flex-wrap:\s*wrap/)
  assert.match(topMatch[1], /min-width:\s*0/)

  const chipMatch = css.match(/\.hub-card-top \.chip\{([^}]+)\}/)
  assert.ok(chipMatch, '.hub-card-top .chip rule missing')
  assert.match(chipMatch[1], /max-width:\s*100%/)
  assert.match(chipMatch[1], /overflow:\s*hidden/)
  assert.match(chipMatch[1], /text-overflow:\s*ellipsis/)

  const slugChipMatch = css.match(/\.hub-card-slug \.chip\{([^}]+)\}/)
  assert.ok(slugChipMatch, '.hub-card-slug .chip rule missing')
  assert.match(slugChipMatch[1], /max-width:\s*100%/)
  assert.match(slugChipMatch[1], /overflow:\s*hidden/)
  assert.match(slugChipMatch[1], /text-overflow:\s*ellipsis/)
})

test('project hub cards render s/<slug> chips on a dedicated .hub-card-slug row with title tooltips', () => {
  const js = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8')
  assert.match(
    js,
    /class="hub-card-slug"><span class="chip" title="' \+ esc\(it\.badge\) \+ '">/,
    'renderWorldProjectsView must render project slug badge in .hub-card-slug with title tooltip'
  )
  assert.match(
    js,
    /class="hub-card-slug"><span class="chip" title="s\/' \+ esc\(sl\) \+ '">/,
    'renderProjectsHub must render community space slug badge in .hub-card-slug with title tooltip'
  )

  const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8')
  assert.match(html, /\/app\.css\?v=20261207c/)
  assert.match(html, /\/app\.js\?v=20261207g/)
})
