import assert from 'node:assert/strict'
import test from 'node:test'
import { sheetPages, showSheet } from './sheet-view.js'

function example(count) {
  const bars = Array.from({ length: count }, (_, i) => ({ top: 4, bottom: 4, length: 96, second: 2 * i }))
  const staff = (clef) => ({
    clef, octaves: bars.map(() => 0),
    bars: bars.map(() => Array.from({ length: 8 }, (_, i) => ({
      at: 12 * i, value: 8, voice: 0, dots: 0, beams: [i % 2 ? 'end' : 'begin'],
      heads: [{ pitch: 60, y: 5, sign: i === 3 ? '♯' : '' }],
    }))),
  })
  return { title: 'Spacing <test>', bars, parts: ['treble', 'bass'].map((clef) => ({
    name: clef, staves: [staff(clef)], keys: bars.map(() => -2), dynamics: [{ bar: 0, at: 0, text: 'mf' }],
  })) }
}

test('200 bars fit the paper with distinct note columns and complete systems', () => {
  const start = performance.now()
  const pages = sheetPages(example(200))
  assert.ok(pages.length > 1)
  assert.equal(pages.join('').match(/data-bar=/g).length, 400)
  for (const page of pages) {
    assert.doesNotMatch(page, /NaN|undefined|<test>/)
    assert.match(page, /Spacing &lt;test&gt;/)
    const bars = [...page.matchAll(/translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+) 1\)"><rect data-bar="(\d+)" y="(-[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
    assert.ok(bars.length && bars.length % 2 === 0)
    for (const [,x,y,scale,,top,width,tall] of bars) {
      assert.ok(+x + scale * width <= 798.001 && +y + +top + +tall <= 1188)
    }
    const heads = [...page.matchAll(/translate\(([\d.]+) 20\)"><ellipse/g)].map((m) => Number(m[1]))
    assert.equal(heads.length, bars.length * 8)
    heads.forEach((x, i) => { if (i % 8) assert.ok(x - heads[i-1] > 16) })
  }
  console.log(`200 bars, two parts, ${pages.length} pages in ${Math.round(performance.now() - start)} ms`)
})

test('Letter and a single part reflow without the other staff', () => {
  const pages = sheetPages(example(10), 'Letter', 1)
  assert.match(pages[0], /viewBox="0 0 840 1087"/)
  assert.doesNotMatch(pages[0], /treble/)
  assert.equal(pages.join('').match(/data-bar=/g).length, 10)
})

// Where each staff has its top line, going down the first page.
const staffLines = (pages) => [...new Set([...pages[0].matchAll(/translate\([\d.]+ ([\d.]+)\) scale/g)].map((m) => Number(m[1])))]

test('staves stand as far apart as their notes need', () => {
  const song = example(40)
  song.parts = [...song.parts, ...structuredClone(song.parts)]
  const lines = staffLines(sheetPages(song))
  assert.ok(lines.length >= 8, `${lines.length} staves on a page`)
  // Very low notes in the first staff push the second one down.
  for (const bar of song.parts[0].staves[0].bars) for (const mark of bar) mark.heads[0].y = 20
  const wide = staffLines(sheetPages(song))
  assert.ok(wide[1] - wide[0] > 20 * 4 + 40, `${wide[1] - wide[0]} between the staves`)
  assert.equal(wide[3] - wide[2], lines[3] - lines[2])
})

test('a dynamic moves below a low note and a stem that goes down', () => {
  const dynamic = (y, voice) => {
    const song = example(1)
    Object.assign(song.parts[0].staves[0].bars[0][0], { value: 4, voice, beams: [], heads: [{ pitch: 40, y, sign: '' }] })
    return Number(sheetPages(song, 'A4', 0)[0].match(/y="([\d.]+)"[^>]*>mf</)[1])
  }
  assert.equal(dynamic(4, 0), 58)
  // The letters are 11 high. The note lies at 4 for each step, and the stem is 26 long.
  assert.ok(dynamic(15, 0) - 11 > 15 * 4 + 3)
  assert.ok(dynamic(9, 1) - 11 > 9 * 4 + 26)
})

test('Print… keeps its colour under the mouse', () => {
  let page = ''
  globalThis.document = { createElement: () => ({ setAttribute() {}, set innerHTML(html) { page = html }, querySelectorAll() { throw Error('drawn') } }) }
  assert.throws(() => showSheet(example(1)), /drawn/)
  delete globalThis.document
  // Of rules that weigh the same, the last one counts.
  const last = [...page.matchAll(/([^{}]*):hover \{ background: ([^;}]*\))/g)].filter(([, who]) => /button$|\[data-print\]$/.test(who)).at(-1)
  assert.equal(last[2], 'var(--on)')
})

test('names, words and dynamics of a file stay text in the sheet', () => {
  const song = example(1)
  const bad = '<img src=x onerror=x()>'
  song.title = bad
  for (const part of song.parts) {
    part.name = bad
    part.dynamics[0].text = bad
    part.staves[0].bars[0][0].lyric = bad
  }
  const pages = sheetPages(song).join('') + sheetPages(song, 'A4', 0).join('')
  assert.doesNotMatch(pages, /<img/)
  assert.match(pages, /&lt;img src=x onerror=x\(\)&gt;/)
})
