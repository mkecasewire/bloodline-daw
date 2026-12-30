// What takes space, and clearing it in the app while the song plays: node --test web/song-space.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { WHY_KEEP, askToKeep, nearlyFull, readAudio } from './song-space.js'
import { instantiate, lend, pull } from './wasm.js'

const encode = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))

function opened() {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  return {
    x, h,
    save: () => pull(x, Uint8Array, (p, n) => x.app_save(h, p, n)),
    load: (project) => lend(x, [encode(project)], (p, n) => x.app_load(h, p, n)),
    plan: () => pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n)),
    run: (name) => assert(lend(x, [encode(name)], (p, n) => x.app_run(h, p, n))),
    /** Adds a recording, on a track if `at` is not negative. */
    add(name, at) {
      const data = new Float32Array(48000).fill(0.1)
      const id = lend(x, [encode(name)], (p, n) => x.app_import_begin(h, p, n, 48000, 1, data.length))
      assert(id && lend(x, [data, data], (...args) => x.app_import_feed(h, id, ...args)))
      if (at >= 0) assert(x.app_import_end(h, id, at, -1))
      return id
    },
  }
}

test('removing unused files while the song plays changes nothing that is heard, and undo still finds its recordings', () => {
  const { x, h, save, plan, run, add } = opened()
  const heard = add('Heard', 0)
  const undone = add('Undone', 0)
  const loose = add('Loose', -1)
  const before = JSON.parse(new TextDecoder().decode(save()))
  assert.deepEqual(before.samples.map(({ id }) => id), [heard, undone, loose])
  // The newest clip is taken away again. Its recording now waits for a redo.
  run('Undo')
  assert.ok(!JSON.parse(new TextDecoder().decode(save())).project.clips.some((c) => c.sample === undone))
  x.app_transport(h, 0.5, true)
  const playing = plan()
  assert.equal(x.app_space_unused(h), 1)
  assert.deepEqual(plan(), playing)
  assert.deepEqual(JSON.parse(new TextDecoder().decode(save())).samples.map(({ id }) => id), [heard, undone])
  run('Redo')
  assert.ok(JSON.parse(new TextDecoder().decode(save())).project.clips.some((c) => c.sample === undone))
})

test('nothing is removed while something is recorded, or from a closed app', () => {
  const { x, h, run, add, save } = opened()
  add('Loose', -1)
  run('Record')
  x.app_transport(h, 0.5, true)
  const removed = x.app_space_unused(h)
  assert.equal(JSON.parse(new TextDecoder().decode(save())).samples.length, removed ? 0 : 1)
  assert.equal(removed, 0)
  assert.equal(x.app_space_unused(h + 1n), 0)
})

test('what a real project says about its audio: used, unused, frozen and stretched', () => {
  const { load, save, add } = opened()
  const [heard, loose, ice] = [add('Heard', 0), add('Loose', -1), add('Ice', 0)]
  const made = JSON.parse(new TextDecoder().decode(save()))
  assert.deepEqual(readAudio(save()).unused, new Set([loose]))
  made.renders = [{ id: 90, sample: heard, speed: 1.5, pitch: 0, frames: 32000 }]
  const audio = readAudio(encode(made))
  assert.deepEqual([audio.stretched, audio.bytes, audio.frozen], [new Map([[90, heard]]), encode(made).length, new Set()])
  made.project.tracks[0].frozen = { sample: ice }
  assert.deepEqual(readAudio(encode(made)).frozen, new Set([ice]))
  assert.equal(readAudio(encode('damaged')), null)
  assert.ok(load(JSON.parse(new TextDecoder().decode(save()))))
})

test('the warning comes with less than 1 GB or a tenth left, and not without numbers', () => {
  assert.equal(nearlyFull({ usage: 9.2e9, quota: 10e9 }), true)
  assert.equal(nearlyFull({ usage: 8.9e9, quota: 10e9 }), false)
  assert.equal(nearlyFull({ usage: 100e9, quota: 500e9 }), false)
  assert.equal(nearlyFull({ usage: 1e6, quota: 300e6 }), false)
  assert.equal(nearlyFull({ usage: 280e6, quota: 300e6 }), true)
  for (const x of [undefined, {}, { usage: 5 }, { usage: 0, quota: 0 }]) assert.equal(nearlyFull(x), false)
})

test('the browser is asked to keep the data with a reason, and a person only once', async () => {
  const run = async (asksPerson, persisted = false) => {
    const values = {}
    const log = []
    const ask = () => askToKeep({
      asksPerson,
      storage: { persisted: async () => persisted, persist: async () => { log.push('asked'); return false } },
      settings: { get: (name) => values[name], set: (name, x) => { values[name] = x } },
      tell: (text) => log.push(text),
    })
    await ask()
    await ask()
    return log
  }
  assert.deepEqual(await run(true), [WHY_KEEP, 'asked'])
  assert.deepEqual(await run(false), [WHY_KEEP, 'asked', 'asked'])
  assert.deepEqual(await run(true, true), [])
  await askToKeep({ storage: undefined, asksPerson: false })
})
