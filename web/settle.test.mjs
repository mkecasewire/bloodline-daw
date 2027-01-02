import assert from 'node:assert/strict'
import { test } from 'node:test'
import { A11Y_FLAG, CTRL_OVERLAY } from './blood-ui/abi.js'
import { forKeys } from './blood-ui/host.js'
import { settling } from './blood-ui/settle.js'

const button = { id: 1n, flags: 0, name: 'Play', value: '', rect: [0, 0, 9, 9] }
const end = { ...button, id: 9n, name: 'Save' }
const clip = (id, x) => ({ id: BigInt(id), flags: 0, name: `Clip ${id}`, value: '\u0001clip', rect: [x, 0, 50, 20] })

test('clips that go on moving stay on the page, and follow when they stop', () => {
  let time = 0, asked = 0
  const settled = settling(() => asked++, () => time)
  const at = (x, focus = 0n, more = []) => settled([button, clip(2, x), clip(3, x + 60), ...more, end], focus)
  const places = (controls) => controls.map((c) => c.rect[0])
  const first = at(0)
  assert.deepEqual(places(first), [0, 0, 60, 0])
  time = 1000
  assert.deepEqual(places(at(5)), [0, 5, 65, 0], 'one change is shown at once')
  time += 16
  const held = at(10, 0n, [clip(4, 200)])
  assert.deepEqual(places(held), [0, 5, 65, 0])
  assert.equal(asked, 1)
  time += 16
  assert.equal(at(15)[1], held[1], 'the same object, so the page has nothing to do')
  time += 200
  const last = at(15)
  assert.deepEqual(places(last), [0, 15, 75, 0])
  assert.equal(asked, 2)
  assert.equal(at(15)[1], last[1])
})

test('moving clips follow at once when the focus moves, and go when none is in view', () => {
  let time = 1000
  const settled = settling(() => {}, () => time)
  settled([clip(2, 0)], 0n)
  settled([clip(2, 5)], 0n)
  time += 16
  assert.equal(settled([clip(2, 10)], 2n)[0].rect[0], 10)
  time += 16
  assert.deepEqual(settled([button], 2n), [button])
})

test('all of the page waits while a view scrolls, also on a slow computer', () => {
  let time = 0
  const waits = []
  const settled = settling((ms) => waits.push(ms), () => time)
  const page = (y, more = []) => [button, ...Array.from({ length: 10 }, (_, i) => ({ ...button, id: BigInt(20 + i), rect: [0, y + 20 * i, 9, 9] })), ...more]
  const at = (y, focus = 0n, more) => settled(page(y, more), focus)[1].rect[1]
  at(0)
  time = 1000
  assert.equal(at(5), 5, 'one change is shown at once')
  for (const y of [7, 8, 10]) {
    time += 200
    assert.equal(at(y), y)
  }
  time += 200
  assert.equal(at(15), 10, 'a picture takes longer than the usual wait')
  assert.deepEqual(waits, [600])
  assert.equal(at(15, 22n), 15, 'the focus is never late')
  time += 200
  assert.equal(at(20, 22n), 20, 'nor what has it')
  time += 200
  at(25)
  time += 16
  assert.equal(at(30), 25)
  assert.equal(at(35, 0n, [{ ...button, id: 99n, flags: 128 }]), 35, 'nor a menu')
  time += 700
  assert.equal(at(40), 40, 'nothing waits after a rest')
})

test('a few controls that change are shown at once', () => {
  let time = 0
  const settled = settling(() => assert.fail('nothing waits'), () => time)
  for (let i = 0; i < 9; i++) assert.equal(settled([button, { ...end, rect: [i, 0, 9, 9] }], 0n)[1].rect[0], i, String(time += 16))
})

test('controls that go to different places are shown at once', () => {
  let time = 0
  const settled = settling(() => assert.fail('nothing waits'), () => time)
  const page = (by) => Array.from({ length: 12 }, (_, i) => ({ ...button, id: BigInt(i), rect: [i * by, 0, 9, 9] }))
  for (let by = 1; by < 6; by++) assert.equal(settled(page(by), 0n)[3].rect[0], 3 * by, String(time += 16))
})

test('nothing waits when the window or a panel beside the song changes the size, also if it all moved one way', () => {
  let time = 0
  const settled = settling(() => assert.fail('nothing waits'), () => time)
  const page = (x) => [...Array.from({ length: 12 }, (_, i) => ({ ...button, id: BigInt(20 + i), rect: [x, 20 * i, 9, 9] })), clip(2, x), clip(3, x + 60)]
  for (let x = 0; x < 6; x++) {
    const shown = settled(page(x), 0n, `${1000 + 2 * x} 900`)
    assert.deepEqual([shown[0].rect[0], shown[12].rect[0]], [x, x], String(time += 16))
  }
})

test('a new size is shown at once though the clips were moving before', () => {
  let time = 1000
  const settled = settling(() => {}, () => time)
  settled([button, clip(2, 0)], 0n, '1000 900')
  for (let x = 5; x < 30; x += 5) settled([button, clip(2, x)], 0n, '1000 900', time += 200)
  assert.equal(settled([button, clip(2, 90)], 0n, '700 900')[1].rect[0], 90)
})

test('values that go on changing follow four times a second, but at once when they are chosen or have the focus', () => {
  let time = 1000
  const waits = []
  const settled = settling((ms) => waits.push(ms), () => time)
  const at = (value, focus = 0n, flags = 0, x = 0) =>
    settled([button, clip(2, x), { ...end, value, flags }, { ...end, id: 10n, value: 'menu ' + value, flags: CTRL_OVERLAY }].slice(0, flags & CTRL_OVERLAY ? 4 : 3), focus)[2].value
  at('a')
  assert.equal(at('b'), 'b', 'one change is shown at once')
  time += 100
  assert.equal(at('c'), 'b')
  assert.deepEqual(waits, [150])
  time += 50
  assert.equal(at('d', 0n, 0, 5), 'd', 'a clip moves too, so the page changes anyway')
  assert.equal(at('f', 9n), 'f', 'the focus is never late')
  assert.equal(at('g', 9n), 'g', 'nor what has it')
  assert.equal(at('h', 9n, 1), 'h', 'nor what is chosen')
  assert.equal(at('i', 0n, CTRL_OVERLAY), 'i')
  assert.equal(at('j', 0n, CTRL_OVERLAY), 'j', 'nor what floats')
  time += 250
  at('k')
  assert.equal(at('l'), 'l')
  time += 20
  assert.equal(at('m'), 'l')
  time += 230
  assert.equal(at('m'), 'm', 'the last one comes too')
})

test('a tab or a choice that has only a value is named after it, and a bare area stays out', () => {
  const plain = { id: 1n, role: 0, flags: 0, name: '', value: 'not a name' }
  const tab = { ...plain, id: 2n, flags: A11Y_FLAG.selectable, value: 'Audio  ' }
  const clip = { ...tab, id: 3n, value: '\u0001clip' }
  assert.deepEqual(forKeys([plain, tab, clip]).map((c) => [c.name, c.value]), [['Audio', '']])
})

test('a tab or a choice that has only a value is named after it, and a bare area stays out', () => {
  const plain = { id: 1n, role: 0, flags: 0, name: '', value: 'not a name' }
  const tab = { ...plain, id: 2n, flags: A11Y_FLAG.selectable, value: 'Audio' }
  const clip = { ...tab, id: 3n, value: '\u0001clip' }
  assert.deepEqual(forKeys([plain, tab, clip]).map((c) => c.name), ['Audio'])
})

test('a tab or a choice that has only a value is named after it, and a bare area stays out', () => {
  const plain = { id: 1n, role: 0, flags: 0, name: '', value: 'not a name' }
  const tab = { ...plain, id: 2n, flags: A11Y_FLAG.selectable, value: 'Audio' }
  const clip = { ...tab, id: 3n, value: '\u0001clip' }
  assert.deepEqual(forKeys([plain, tab, clip]).map((c) => c.name), ['Audio'])
})

test('a tab or a choice that has only a value is named after it, and a bare area stays out', () => {
  const plain = { id: 1n, role: 0, flags: 0, name: '', value: 'not a name' }
  const tab = { ...plain, id: 2n, flags: A11Y_FLAG.selectable, value: 'Audio  ' }
  const clip = { ...tab, id: 3n, value: '\u0001clip' }
  assert.deepEqual(forKeys([plain, tab, clip]).map((c) => [c.name, c.value]), [['Audio', '']])
})
