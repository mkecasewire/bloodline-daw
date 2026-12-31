// The app's undo steps after opening a song again: node --test web/kept-steps.test.mjs, after node tools/build.mjs app
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { brokeOver, sealOf, trySteps } from './kept-steps.js'
import { addSteps, readAudio } from './song-space.js'
import { instantiate, lend, pull } from './wasm.js'

const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))

function app() {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  return {
    x, h,
    save: () => pull(x, Uint8Array, (p, n) => x.app_save_apart(h, p, n)),
    steps: () => pull(x, Uint8Array, (p, n) => x.app_steps_save(h, p, n)),
    load: (json) => lend(x, [json], (p, n) => x.app_load(h, p, n)),
    use: (steps, there) => lend(x, [steps, Uint32Array.from(there)], (...at) => x.app_steps_load(h, ...at)),
    run: (name) => lend(x, [encode(name)], (p, n) => x.app_run(h, p, n)),
    /** Adds a recording on a track of its own. */
    add(name) {
      const data = new Float32Array(48000).fill(0.1)
      const id = lend(x, [encode(name)], (p, n) => x.app_import_begin(h, p, n, 48000, 1, data.length))
      assert(id && lend(x, [data, data], (...args) => x.app_import_feed(h, id, ...args)))
      assert(x.app_import_end(h, id, 0, -1))
      return id
    },
  }
}

test('after opening a song again, undo and redo lead through the same songs, and its recordings stay', () => {
  const a = app()
  assert.equal(a.steps().length, 0)
  const states = [a.save()]
  const [one, two] = [a.add('One'), a.add('Two')]
  a.run('Add group')
  const last = a.save()
  const steps = a.steps()

  const b = app()
  assert(b.load(last))
  const revision = b.x.app_revision(b.h)
  assert.equal(b.use(steps, [one, two]), 3)
  assert.equal(b.x.app_revision(b.h), revision, 'the page has nothing to save')
  for (let i = 0; i < 3; i++) {
    a.run('Undo')
    b.run('Undo')
    assert.equal(decode(b.save()), decode(a.save()))
    assert.notEqual(decode(b.save()), decode(states.at(-1)))
    states.push(b.save())
  }
  // Both recordings are only in steps that can be repeated now, and those are kept as well.
  const audio = readAudio(b.save())
  assert.deepEqual(audio.unused, new Set([one, two]))
  addSteps(audio, b.steps(), true)
  assert.deepEqual([audio.unused, audio.bytes, audio.steps], [new Set(), b.save().length, b.steps().length])
  assert.equal(b.x.app_space_unused(b.h), 1)
  const c = app()
  assert(c.load(b.save()))
  assert.equal(c.use(b.steps(), [one, two]), 3)
  assert.equal(c.x.app_space_unused(c.h), 1)
  for (let i = 0; i < 3; i++) c.run('Redo')
  assert.equal(decode(c.save()), decode(last))
  assert.deepEqual(JSON.parse(decode(c.save())).samples.map(({ id }) => id), [one, two])
})

test('the seal fits one song and its steps, and a page that broke over steps says so once', async () => {
  const seal = await sealOf(encode('song'), encode('steps'))
  assert.match(seal, /^[0-9a-f]{64}$/)
  assert.equal(await sealOf(encode('song'), encode('steps')), seal)
  for (const pair of [['song', 'step'], ['son', 'gsteps'], ['steps', 'song']]) assert.notEqual(await sealOf(...pair.map(encode)), seal)

  const stored = new Map()
  const localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)), removeItem: (key) => stored.delete(key) }
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true })
  trySteps(3)()
  assert.equal(brokeOver(3), false)
  trySteps(3)
  assert.deepEqual([brokeOver(4), brokeOver(3), brokeOver(3)], [false, true, false])
})
