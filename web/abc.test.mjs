import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { listenForTunes } from './abc.js'
import { kindOf } from './gather.js'
import { instantiate, lend, pull } from './wasm.js'

const TUNE = 'X:1\nT:Small\nM:2/4\nK:G\n|:"G"GB d2:|\n'
const tracks = (x, h) => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, size) => x.app_save(h, ptr, size)))).project.tracks.length
const app = async () => {
  const exports = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  return { exports, handle: exports.open_surface(1440, 900, 0), wake() {} }
}

/** A key or a pasted text, and whether the page kept it from the listeners after it. */
function event(type, more) {
  const e = Object.assign(new Event(type, { cancelable: true }), more)
  e.stopImmediatePropagation = () => { e.kept = true; Event.prototype.stopImmediatePropagation.call(e) }
  return e
}

test('the empty song leaves Ctrl+V to the browser and shows the pasted tune, a song that waits for nothing does not', async () => {
  const ui = await app()
  const page = new EventTarget()
  listenForTunes(() => ui, page)
  const press = () => { const e = event('keydown', { key: 'v', ctrlKey: true }); page.dispatchEvent(e); return !!e.kept }
  const paste = (text) => { const e = event('paste', { clipboardData: { getData: () => text } }); page.dispatchEvent(e); return e.defaultPrevented }
  assert.equal(press(), true)
  assert.equal(paste('Dear all'), true)
  assert.equal(press(), true, 'a text that is no tune opens nothing')
  assert.equal(paste(TUNE), true)
  // The preview is open now, and the song has not changed.
  assert.equal(press(), false)
  assert.equal(paste(TUNE), false)
  assert.equal(tracks(ui.exports, ui.handle), 0)
})

test('a file with a tune is known by its name and opens in the app', async () => {
  assert.equal(await kindOf(new File([TUNE], 'small.abc')), 'score')
  const { exports, handle } = await app()
  const open = (text) => lend(exports, [new TextEncoder().encode('small'), new TextEncoder().encode(text)], (...slices) => exports.app_abc_open(handle, ...slices, -1, -1))
  assert.equal(open('nothing'), 0)
  assert.equal(open(TUNE), 1)
})
