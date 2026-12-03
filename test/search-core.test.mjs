// node --test cloudflare/openaw-app/test/search-core.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { tokens, rankDocs, cap, moreLabel } from '../public/search-core.js'

const DOCS = [
  { title: 'awdk', text: 'the agent development kit', href: '/p/awdk', date: '2026-11-01T00:00:00Z' },
  { title: 'awnode', text: 'local gateway and hub', href: '/p/awnode', date: '2026-10-01T00:00:00Z' },
  { title: 'awdk release 1.2', text: 'agent kit release notes', href: '/u/1', date: '2026-11-20T00:00:00Z' },
]
const NOW = Date.parse('2026-11-25T00:00:00Z')

test('tokens: lowercased, de-duplicated, one-character words dropped', () => {
  assert.deepEqual(tokens('Awdk AWDK a awdk, the!'), ['awdk', 'the'])
  assert.deepEqual(tokens(''), [])
  assert.deepEqual(tokens(null), [])
  assert.deepEqual(tokens('c++ awd-kit'), ['c++', 'awd-kit'])
})

test('an empty query matches nothing', () => {
  assert.deepEqual(rankDocs(DOCS, ''), [])
  assert.deepEqual(rankDocs(DOCS, '   '), [])
})

test('every token must match — AND, not OR', () => {
  const hit = rankDocs(DOCS, 'awdk release', NOW)
  assert.equal(hit.length, 1)
  assert.equal(hit[0].href, '/u/1')
})

test('a title hit outranks a body hit', () => {
  const docs = [
    { title: 'gateway', text: 'about awdk', href: '/a', date: '2026-11-01T00:00:00Z' },
    { title: 'awdk', text: 'about nothing else', href: '/b', date: '2026-11-01T00:00:00Z' },
  ]
  assert.equal(rankDocs(docs, 'awdk', NOW)[0].href, '/b')
})

test('recency breaks a tie', () => {
  const docs = [
    { title: 'awdk old', text: 'x', href: '/old', date: '2024-01-01T00:00:00Z' },
    { title: 'awdk new', text: 'x', href: '/new', date: '2026-11-20T00:00:00Z' },
  ]
  assert.equal(rankDocs(docs, 'awdk', NOW)[0].href, '/new')
})

test('cap keeps the real total and the rest is revealed by the label', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ href: `/${i}`, title: `t${i}` }))
  const { shown, more, total } = cap(rows, 5)
  assert.equal(shown.length, 5)
  assert.equal(more, 4)
  assert.equal(total, 9)
  assert.equal(shown.length + more, total)
  assert.equal(moreLabel(more), '+4 more')
  assert.equal(moreLabel(0), '')
})

test('documents may be missing fields without throwing', () => {
  assert.deepEqual(rankDocs([{}, null, { title: 'awdk' }], 'awdk', NOW).length, 1)
  assert.deepEqual(cap(null, 5), { shown: [], more: 0, total: 0 })
})
