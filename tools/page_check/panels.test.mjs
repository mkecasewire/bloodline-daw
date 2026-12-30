import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { ACCEPTED, LEFT_OUT, PANELS } from './panels.mjs'
import { contrast, textFaults } from './text.mjs'

const picture = (grey) => ({ width: 100, height: 100, rgba: Buffer.alloc(40000, grey) })
const text = (text, box, more) => ({ text, full: box, wanted: box, shown: box, colour: '#000000', cut: false, off: false, ...more })

test('black on white has the contrast 21, and each theme asks for its own', () => {
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21)
  const grey = [text('grey', [10, 10, 40, 20], { colour: '#6c6c6c' })]
  assert.deepEqual(textFaults(grey, picture(255), 4.5), [])
  assert.deepEqual(textFaults(grey, picture(255), 7), ['Hard to read: "grey", 5.3 to 1'])
})

test('what cannot be used now needs less contrast, but not none', () => {
  const run = (colour) => [text('later', [10, 10, 40, 20], { off: true, colour })]
  assert.deepEqual(textFaults(run('#888888'), picture(255), 4.5), [])
  assert.deepEqual(textFaults(run('#bbbbbb'), picture(255), 4.5), ['Hard to read: "later", 1.9 to 1'])
})

test('a text that is cut, outside or under another is a fault, and one beside another is not', () => {
  assert.deepEqual(textFaults([
    text('cut', [10, 10, 40, 20], { full: [10, 10, 50, 20] }),
    text('out', [80, 30, 100, 40], { wanted: [80, 30, 130, 40], full: [80, 30, 130, 40] }),
    text('low', [10, 50, 40, 60], { cut: true }),
    text('one', [10, 70, 40, 80]), text('two', [30, 72, 60, 82]), text('three', [60, 72, 90, 82]),
  ], picture(255), 4.5), ['Cut off above or below: "low"', 'Cut off: "cut"', 'Outside the window: "out"', 'Over each other: "one" and "two"'])
})

test('every command that opens a panel has a line, or a reason why not', async () => {
  const source = await readFile(new URL('../../app/commands.blood', import.meta.url), 'utf8')
  const commands = [...source.matchAll(/Command \{ name: "([^"$]+)"/g)].map(([, name]) => name)
  const opened = new Set(PANELS.flatMap(({ open }) => open))
  const missing = commands.filter((name) => (name.endsWith('…') || /^(Add effect|Use instrument): /.test(name)) && !opened.has(name) && !(name in LEFT_OUT))
  assert.deepEqual(missing, [], 'Add each to PANELS or LEFT_OUT in tools/page_check/panels.mjs')
  assert.equal(new Set(PANELS.map(({ name }) => name)).size, PANELS.length)
  for (const reason of [...Object.values(LEFT_OUT), ...ACCEPTED.map(([, why]) => why)]) assert(reason)
})
