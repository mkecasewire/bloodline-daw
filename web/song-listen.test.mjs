// Run after `node tools/build.mjs`: node --test web/song-listen.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { beginning, createSongListen, FIRST_SECONDS } from './song-listen.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 44100
const compile = async (name) => WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const x = instantiate(await compile('app'))
const module = await compile('engine')

function hidden(use) {
  const app = x.open_surface(1, 1, 0)
  try {
    return use(app)
  } finally {
    x.close_surface(app)
  }
}
const load = (app, json) => !!lend(x, [json], (ptr, n) => x.app_load(app, ptr, n))
// A template with notes only, whose first ones may come later.
const json = (later) => hidden((app) => {
  assert(x.app_template(app, 5))
  const saved = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(app, ptr, n))))
  for (const clip of saved.project.clips) clip.start += later
  return new TextEncoder().encode(JSON.stringify(saved))
})
const { signal } = new AbortController()
const peak = (data) => data.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
const make = (text) => beginning({ json: text, samples: new Map() }, { x, hidden, load, engine: new Engine(module, RATE), rate: RATE, signal })

test('the first seconds of a song are made without opening it, from its first note on', async () => {
  for (const later of [0, 64]) {
    const { rate, channels } = await make(json(later))
    assert.deepEqual([rate, channels.length, channels[0].length], [RATE, 2, FIRST_SECONDS * RATE])
    assert(peak(channels[0].subarray(0, RATE)) > 0.05, `silent at first, ${later} beats later`)
  }
  await assert.rejects(make(new TextEncoder().encode('{}')), /cannot be read/)
  await assert.rejects(make(hidden((app) => pull(x, Uint8Array, (ptr, n) => x.app_save(app, ptr, n)).slice())), /no clips/)
})

test('the last kept export is heard if there is one that can be read', async () => {
  const log = []
  let sound, hearing = true
  const listen = createSongListen({
    context: () => ({ sampleRate: RATE }), x: () => x, hidden, load, engine: async () => module,
    exports: async (id) => id === 1 ? [{ file: 'new' }, { file: 'old' }] : id === 2 ? [{ file: 'damaged' }] : [],
    decode: async (file) => { if (file === 'damaged') throw Error('no'); return file },
    read: async (id) => id === 2 ? { json: json(0), samples: new Map() } : undefined,
    heard: (id, on) => { log.push([id, on]); return hearing && on },
    report: (text) => log.push(text),
    preview({ store, onState }) {
      sound = store.sample
      return { select: (id) => log.push(`select ${id}`), play: () => onState(Number(log.at(-1).slice(7)), 0, true) }
    },
  })
  listen.hear(1)
  assert.equal(await sound(1), 'new')
  listen.hear(2)
  assert.equal((await sound(2)).channels[0].length, FIRST_SECONDS * RATE)
  listen.hear(3)
  await assert.rejects(sound(3), /no longer there/)
  const late = sound(2)
  listen.stop()
  await assert.rejects(late, { name: 'AbortError' })
  // The list was closed while it was loading.
  hearing = false
  log.length = 0
  listen.hear(1)
  assert.deepEqual(log, ['select 0', 'select 1', [1, true], 'select 0'])
})
