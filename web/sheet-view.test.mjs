import assert from 'node:assert/strict'
import test from 'node:test'
import { sheetPages } from './sheet-view.js'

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
    const bars = [...page.matchAll(/translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+) 1\)"><rect data-bar="(\d+)" y="-44" width="([\d.]+)"/g)]
    assert.ok(bars.length && bars.length % 2 === 0)
    for (const [,x,y,scale,,width] of bars) {
      assert.ok(+x + scale * width <= 798.001 && +y + 82 <= 1188)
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

test('tablature has a line for each string with the frets on them, and no clef or key of notes', () => {
  const song = example(1)
  const staff = song.parts[0].staves[0]
  Object.assign(staff, { clef: 'tab', lines: 6 })
  for (const mark of staff.bars[0]) mark.heads = [{ pitch: 45, y: 10, fret: 5 }]
  const [page] = sheetPages(song, 'A4', 0)
  assert.equal(page.match(/M111 [\d.]+L798/g).length, 6)
  assert.equal(page.match(/y="43\.6" font-size="10"[^>]*>5</g).length, 8)
  assert.doesNotMatch(page, /ellipse|♭/)
})
