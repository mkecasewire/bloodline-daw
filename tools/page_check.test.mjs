import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { accessibilityFaults, checkFaults, comparePng, encodePng, hasDemoTracks, readPng } from './page_check.mjs'

test('PNG comparison ignores identical pixels and highlights a single change', () => {
  const pixels = Buffer.from([50, 60, 70, 255, 2, 2, 2, 255, 70, 80, 90, 255, 255, 255, 255, 255])
  const original = encodePng(2, 2, pixels)
  assert.deepEqual(readPng(original), { width: 2, height: 2, rgba: pixels })
  assert.deepEqual(comparePng(original, original), { changed: 0, png: null })
  pixels[8]++
  const { changed, png } = comparePng(original, encodePng(2, 2, pixels))
  assert.equal(changed, 1)
  const mark = readPng(png)
  assert.equal(mark.rgba.readUInt32BE(8), 0xff007fff)
  assert.equal(mark.rgba[0], mark.rgba[1])
})

test('PNG filters reconstruct RGB including the left and upper neighbours', () => {
  // Each row decodes to two grey pixels, 10 and 30, with a different filter.
  const raw = Buffer.from([
    0, 10, 10, 10, 30, 30, 30,
    1, 10, 10, 10, 20, 20, 20,
    2, 0, 0, 0, 0, 0, 0,
    3, 5, 5, 5, 10, 10, 10,
    4, 0, 0, 0, 0, 0, 0,
  ])
  const compressed = deflateSync(raw)
  const pixels = Buffer.from(Array(5).fill([10, 10, 10, 255, 30, 30, 30, 255]).flat())
  const original = encodePng(2, 5, pixels)
  const rgb = Buffer.concat([original.subarray(0, 41), compressed, original.subarray(-16)])
  rgb[25] = 2
  rgb.writeUInt32BE(crc32(rgb.subarray(12, 29)), 29)
  rgb.writeUInt32BE(compressed.length, 33)
  rgb.writeUInt32BE(crc32(rgb.subarray(37, -16)), rgb.length - 16)
  assert.equal(comparePng(original, rgb).changed, 0)
})

test('a resize counts missing and new pixels once and marks the union', () => {
  const portrait = encodePng(1, 2, Buffer.alloc(8, 255))
  const landscape = encodePng(2, 1, Buffer.alloc(8, 255))
  const { changed, png } = comparePng(portrait, landscape)
  assert.equal(changed, 2)
  const image = readPng(png)
  assert.equal(image.width, 2)
  assert.equal(image.height, 2)
})

test('corrupt PNGs fail instead of looking like a visual difference', () => {
  const good = encodePng(1, 1, Buffer.alloc(4))
  for (const i of [0, 8, 17, 42, good.length - 1]) {
    const damaged = Buffer.from(good)
    damaged[i] ^= 1
    assert.throws(() => comparePng(good, damaged), /PNG/)
  }
  for (let i = 0; i < good.length; i++) assert.throws(() => readPng(good.subarray(0, i)))
})

function control(id, role, name, properties = { focusable: true }) {
  return {
    backendDOMNodeId: id, role: { value: role }, name: { value: name },
    properties: Object.entries(properties).map(([name, value]) => ({ name, value: { value } })),
  }
}

test('names, roles and visible duplicate buttons are checked separately', () => {
  const tree = [
    control(1, 'button', 'Load'), control(2, 'button', ' Load '), control(3, 'slider', '  '),
    control(4, 'generic', 'Drag'), control(5, 'textbox', 'Load'), control(6, 'button', 'Save', { disabled: true }),
    { ...control(7, 'button', ''), ignored: true }, control(8, 'RootWebArea', ''),
  ]
  const order = [1, 2, 3, 4, 5, 1]
  assert.deepEqual(accessibilityFaults(tree, order), ['Duplicate button: Load (2)', 'Missing name: slider', 'Missing role: Drag'])
  assert.deepEqual(accessibilityFaults(tree, order, new Set([1])), ['Missing name: slider', 'Missing role: Drag'])
})

test('Tab must visit every enabled control and return to the start', () => {
  const tree = [control(1, 'button', 'Play'), control(2, 'switch', 'Loop')]
  assert.deepEqual(accessibilityFaults(tree, [1, 2, 1]), [])
  assert.deepEqual(accessibilityFaults(tree, [1, 1]), ['Tab missed switch: Loop'])
  // Clips are reached with the arrow keys.
  assert.deepEqual(accessibilityFaults([...tree, control(3, 'button', 'Bass', { roledescription: 'clip' })], [1, 2, 1]), [])
  assert.deepEqual(accessibilityFaults(tree, [1, 2, 2]), ['Tab did not return to start'])
  assert.throws(() => checkFaults(accessibilityFaults([], []), {}), /No controls/)
})

test('Tab skips the instrument surface but still has to reach its controls', () => {
  const tree = [control(1, 'group', 'Instrument'), control(2, 'slider', 'Cutoff'), control(3, 'button', 'Instrument')]
  assert.deepEqual(accessibilityFaults(tree, [2, 3, 2]), [])
  assert.deepEqual(accessibilityFaults(tree, [2, 2]), ['Tab missed button: Instrument'])
  assert.deepEqual(accessibilityFaults([tree[0]], []), ['No controls in the accessibility tree'])
})

test('a known fault needs a reason and must still occur, with no new faults', () => {
  const known = { 'Duplicate button: Mute (2)': 'One control per track' }
  checkFaults(Object.keys(known), known)
  assert.throws(() => checkFaults([], known), /No longer reproduced/)
  assert.throws(() => checkFaults([...Object.keys(known), 'Missing name: slider'], known), /New fault/)
  assert.throws(() => checkFaults(['a'], { a: '' }), /Explain/)
})

test('the demo has four track headers even when the file player adds a volume control', () => {
  const names = ['Drums', 'Bass', 'Chords', 'Lead']
  const headers = names.map((name, i) => ({ name, description: `Track ${i + 1}. Enter renames it.` }))
  const sliders = [...names, 'Main', 'Preview'].map(name => ({ name: name + ' volume', description: '' }))
  assert.equal(hasDemoTracks([...headers, ...sliders]), true)
  assert.equal(hasDemoTracks([...headers.slice(1), ...sliders]), false)
  assert.equal(hasDemoTracks([...headers, { name: 'More', description: 'Track 5. Enter renames it.' }]), false)
  assert.equal(hasDemoTracks([...headers.slice(1), headers[1]]), false)
})
