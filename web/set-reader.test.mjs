import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { largeSet, longClip } from '../tools/live_sets/large.mjs'
import { readSet } from './set-reader.js'
import { instantiate, lend, pull } from './wasm.js'

const wasm = new URL('../dist/app.wasm', import.meta.url)
const skip = !existsSync(wasm) && 'needs the app build'
const module = skip || new WebAssembly.Module(readFileSync(wasm))
const encode = (text) => new TextEncoder().encode(text)
const packed = (xml) => new File([gzipSync(xml)], 'Big.als')
const xml = skip || encode(largeSet(4e6, 12))

function open() {
  const x = instantiate(module)
  const h = x.open_surface(1440, 900, 0)
  return {
    x, h,
    give: (name, ...data) => lend(x, data, (...slices) => x[name](h, ...slices)),
    read: (name) => Buffer.from(pull(x, Uint8Array, (ptr, length) => x[name](h, ptr, length))).toString(),
    go: (file, more) => readSet(file, { exports: x, handle: h, signal: new AbortController().signal, ...more }),
  }
}

function build(app) {
  const needs = app.read('app_live_needs')
  assert(app.give('app_live_build', new Uint32Array(JSON.parse(needs).sources.length)))
  return needs + app.read('app_save') + app.read('app_import_text')
}

test('a set read in steps makes the same song as one read at once', { skip }, async () => {
  const [once, steps] = [open(), open()]
  assert(once.give('app_live_open', encode('Big'), xml))
  const shares = []
  assert.equal(await steps.go(packed(xml), { progress: (share) => shares.push(share) }), true)
  assert.equal(build(steps), build(once))
  assert(shares.length > 10 && shares.every((share, i) => share >= (shares[i - 1] ?? 0) && share < 1), 'the share that is done goes up')
})

test('a file that claims to be huge gets little memory, and the set is still read', { skip }, () => {
  const app = open()
  const before = app.x.memory.buffer.byteLength
  for (let i = 0; i < 3; i++) assert(lend(app.x, [encode('Big')], (ptr, length) => app.x.app_live_begin(app.h, ptr, length, 2 ** 31)))
  assert(app.x.memory.buffer.byteLength - before < 100e6)
  assert(app.give('app_live_add', xml))
  let share = 0
  while (share >= 0 && share < 1) share = app.x.app_live_read(app.h)
  assert.equal(share, 1)
})

test('sets that claim a gigabyte and bring a few bytes take almost no memory, in two windows', { skip }, () => {
  const { x, h } = open()
  const windows = [h, x.open_surface(1440, 900, 0)]
  const before = x.memory.buffer.byteLength
  for (const w of [...windows, ...windows]) {
    assert(lend(x, [encode('Big')], (ptr, length) => x.app_live_begin(w, ptr, length, 2 ** 30)))
    assert(lend(x, [encode('<Ableton>')], (ptr, length) => x.app_live_add(w, ptr, length)))
  }
  const taken = x.memory.buffer.byteLength - before
  assert(taken < 8e6, `${taken} bytes`)
  for (const w of windows) assert.equal(x.app_live_read(w), -1)
})

test('Cancel in the middle leaves the song as it was changed meanwhile', { skip }, async () => {
  for (const at of [0.2, 0.7]) {
    const app = open()
    const cancel = new AbortController()
    let last
    assert.equal(await app.go(packed(xml), { signal: cancel.signal, progress(share) {
      last = share
      if (share < at || cancel.signal.aborted) return
      assert(app.give('app_run', encode('Add audio track')))
      cancel.abort()
    } }), false)
    assert(last < at + 0.1, `it went on to ${last}`)
    assert.equal(JSON.parse(app.read('app_save')).project.tracks.length, 1)
    assert.equal(app.read('app_live_needs'), '')
    assert.equal(app.x.app_live_read(app.h), -1)
  }
  const app = open()
  const cancel = new AbortController()
  setTimeout(() => cancel.abort(), 20)
  assert.equal(await app.go(packed(xml), { signal: cancel.signal, ready: () => new Promise(() => {}) }), false)
})

test('one clip with 100,000 notes is read in many short calls, and Cancel stops in the middle of it', { skip }, async () => {
  const set = encode(longClip(100_000))
  // `stop` ends the reading after that many calls; the clip begins once the elements are found, at a share of 0.3.
  const run = async (stop) => {
    const app = open()
    const cancel = new AbortController()
    let calls = 0
    const exports = { ...app.x, app_live_read(h) {
      const share = app.x.app_live_read(h)
      if (share >= 0.3 && ++calls === stop) cancel.abort()
      return share
    } }
    return { app, done: await app.go(packed(set), { exports, signal: cancel.signal }), calls }
  }
  const { app, done, calls } = await run()
  assert(done && calls > 150, `the clip took ${calls} calls`)
  assert.match(build(app), /Long take/)
  const stopped = await run(50)
  assert.deepEqual([stopped.done, stopped.app.read('app_live_needs')], [false, ''])
  assert(stopped.calls < 80, `it went on for ${stopped.calls - 50} calls`)
})

test('a file that is no set is refused', { skip }, async () => {
  await assert.rejects(open().go(new File(['RIFF'], 'a.als')), /not an Ableton Live set/)
  await assert.rejects(open().go(new File([gzipSync(xml).subarray(0, 60)], 'a.als')), /damaged/)
  assert.equal(await open().go(packed('<x/>')), false)
})
