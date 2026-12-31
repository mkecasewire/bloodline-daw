import test from 'node:test'
import assert from 'node:assert/strict'
import { mixCopy, mixRows } from './mix-sheet.js'

test('the mix sheet prints only selected tracks and their plugins, marking absent files without listing them', () => {
  const song = { title: '<take>', summary: '91 BPM', lost: [7], tracks: [
    { line: 'A & B', effects: ['Delay', 'Reverb'], plugins: ['Hall · Studio · 2'], recordings: [7] },
    { line: 'C', effects: [], plugins: ['Hall · Studio · 2'], recordings: [8] },
    { line: 'Hidden', effects: [], plugins: ['Other'], recordings: [] },
  ] }
  const rows = mixRows(song, id => id !== 8)
  const { text, page } = mixCopy(song, rows.slice(0, 2))
  assert.equal(text, '<take>\n91 BPM\nPlugin · Hall · Studio · 2\n\nA & B · missing recording\n    1. Delay\n    2. Reverb\nC · missing recording\n')
  assert.match(page, /&lt;take&gt;/)
  assert.match(page, /A &amp; B/)
  assert.doesNotMatch(page, /<take>|Hidden|Other/)
})
