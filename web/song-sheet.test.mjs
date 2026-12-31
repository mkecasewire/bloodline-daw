import assert from 'node:assert/strict'
import test from 'node:test'
import { layOut, letterAt, songPages } from './song-sheet.js'

// Every letter is half as wide as it is high.
const measure = (s, size) => [...s].length * size * 0.5
const verse = (line = 0) => ({ line, head: false, text: 'Paper boats on a copper sea', chords: [
  { at: 0, name: 'C' }, { at: 6, name: 'G' }, { at: 13, name: 'Am' }, { at: 20, name: 'F#m7' }] })
const head = (text) => ({ line: -1, head: true, text, chords: [] })
const page = { height: 1188, columns: 1, size: 20, measure }

test('each chord stands over its letter, and the words are whole', () => {
  const [[line]] = layOut([verse()], page)
  const at = Object.fromEntries(line.pieces.filter((p) => p.name).map((p) => [p.name, p.x / 10]))
  assert.deepEqual(at, { C: 0, G: 6, Am: 13, 'F♯m7': 20 })
  assert.equal(line.pieces.map((p) => p.text).join(''), 'Paper boats on a copper sea')
})

test('no chord touches the next one, and long lines are broken between words inside the column', () => {
  const crowded = { ...verse(), text: 'on a hill '.repeat(12).trim(), chords: Array.from({ length: 30 }, (_, i) => ({ at: 3 * i, name: 'C#m7b5' })) }
  for (const columns of [1, 2]) {
    const width = columns === 1 ? 728 : 348
    const [lines] = layOut([crowded, { ...verse(), text: 'x'.repeat(300), chords: [] }], { ...page, columns })
    for (const { pieces } of lines) {
      const chords = pieces.filter((p) => p.name)
      chords.forEach((p, i) => {
        if (i) assert.ok(p.x > chords[i - 1].x + measure(p.name, 17.2))
        assert.ok(p.x + measure(p.name, 17.2) <= width)
      })
      for (const p of pieces) assert.ok(p.x + measure(p.text.trimEnd(), 20) <= width)
    }
    assert.equal(lines.flatMap((l) => l.pieces).filter((p) => !p.filler).map((p) => p.text).join(''), crowded.text + 'x'.repeat(300))
  }
})

test('a name of a part stays with its verse, and the letters fit one page if they can', () => {
  const song = (parts) => ({ title: 'Boats <b>', rows: Array.from({ length: parts }, (_, i) => [head(`Verse ${i + 1}`), verse(4 * i), verse(4 * i + 1), verse(4 * i + 2), verse(4 * i + 3)]).flat() })
  const one = songPages(song(5), { measure })
  assert.equal(one.svg.length, 1)
  assert.ok(one.size >= 11 && one.size < 22)
  assert.match(one.svg[0], /Boats &lt;b&gt;/)
  assert.ok(songPages(song(5), { measure, columns: 2 }).size > one.size)
  const long = songPages(song(40), { measure, columns: 2, paper: 'Letter' })
  assert.equal(long.size, 17)
  assert.ok(long.svg.length > 1)
  for (const lines of long.placed) {
    for (const [i, l] of lines.entries()) {
      assert.ok(l.y <= 1087 - 52)
      if (l.head) assert.ok(lines[i + 1].x === l.x && !lines[i + 1].head)
    }
  }
})

test('a chord let go over a letter goes to it, also on the second line of a broken one', () => {
  const placed = layOut([verse(3), { ...verse(4), text: 'long '.repeat(30) }], page)
  const [first, second, third] = placed[0]
  const sheet = { placed, size: 20, measure }
  assert.equal(letterAt(sheet, 0, 3, first.x + 142, first.y - 20), 14)
  assert.equal(letterAt(sheet, 0, 3, 9999, first.y), 27)
  assert.equal(letterAt(sheet, 0, 4, second.x + 100, third.y - 5), third.pieces[0].at + 10)
  assert.equal(letterAt(sheet, 0, 9, 0, 0), -1)
})
