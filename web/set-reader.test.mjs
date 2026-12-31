import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { largeSet } from '../tools/live_sets/large.mjs'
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

test('a file that is no set is refused', { skip }, async () => {
  await assert.rejects(open().go(new File(['RIFF'], 'a.als')), /not an Ableton Live set/)
  await assert.rejects(open().go(new File([gzipSync(xml).subarray(0, 60)], 'a.als')), /damaged/)
  assert.equal(await open().go(packed('<x/>')), false)
})
