// Run after `node tools/build.mjs`: node --test web/listen-first.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { createListenFirst } from './listen-first.js'
import { createSecondOutput } from './second-output.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const BLOCK = 128
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [appModule, engineModule] = [await wasm('app'), await wasm('engine')]
const HEADPHONES = { kind: 'device', id: 'h', name: 'Headphones' }

function memory(kept = {}) {
  return { kept, getItem: (key) => kept[key] ?? null, setItem: (key, value) => (kept[key] = String(value)), removeItem: (key) => delete kept[key] }
}

/** The marks of one page, by default with an app that only remembers them. */
function page(storage, { song = 3, values = {}, app } = {}) {
  const p = { values, said: '', ids: [], song }
  p.settings = { get: (key) => p.values[key], set: (key, value) => (p.values[key] = value) }
  p.marks = createListenFirst({
    song: () => p.song, settings: p.settings, storage: () => storage, trouble: (text) => (p.said = text),
    app: app ?? { marks: () => p.ids, use: (ids) => ((p.ids = ids), true) },
  })
  return p
}

/** An app with this song, or with the template "New song". */
function songOf(json) {
  const x = instantiate(appModule)
  const h = x.open_surface(1200, 800, 0)
  if (json) assert.ok(lend(x, [json], (ptr, length) => x.app_load(h, ptr, length)))
  else assert.ok(x.app_template(h, 2))
  return {
    save: () => pull(x, Uint8Array, (ptr, length) => x.app_save(h, ptr, length)),
    use: (ids) => !!lend(x, [Uint32Array.from(ids)], (ptr, length) => x.app_use_marks(h, ptr, length)),
    marks: () => [...pull(x, Uint32Array, (ptr, length) => x.app_marks(h, ptr, length))],
    apart: () => [...pull(x, Uint32Array, (ptr, length) => x.app_second(h, ptr, length))].slice(1),
    plan: () => pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length)),
  }
}

test('after a reload with two marks nothing of them is in Main from the first block on, and the song is the same', () => {
  const json = songOf().save()
  // Its two groups have all that sounds, and one of their tracks also feeds a return.
  const { tracks } = JSON.parse(new TextDecoder().decode(json)).project
  const groups = tracks.filter((t) => tracks.some(({ group }) => group === t.id)).map((t) => t.id)
  assert.equal(groups.length, 2)
  const storage = memory()
  const before = page(storage, { values: { second: HEADPHONES } })
  before.ids = groups
  before.marks.keep()

  const app = songOf(json)
  const play = (messages) => {
    const engine = new Engine(engineModule, RATE)
    for (const { what, marks } of messages) assert.ok(lend(engine.x, [Uint32Array.from(marks)], (ptr, length) => engine.x.bl_second(engine.handle, what, ptr, length)))
    assert.equal(engine.plan(app.plan()), 0)
    engine.x.bl_play(engine.handle, 0)
    const [left, right] = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
    let [main, own] = [0, 0]
    for (let at = 0; at < 4 * RATE; at += BLOCK) {
      engine.render(BLOCK)
      engine.second(left, right)
      for (let i = 0; i < BLOCK; i++) {
        main = Math.max(main, Math.abs(engine.left[i]), Math.abs(engine.right[i]))
        own = Math.max(own, Math.abs(left[i]), Math.abs(right[i]))
      }
    }
    return { main, own }
  }
  assert.ok(play([]).main > 0.01)
  const after = page(storage, { values: { second: HEADPHONES }, app })
  const sent = []
  const second = createSecondOutput({ audio: { second: (message) => sent.push(message) }, settings: after.settings, onChange() {}, missing() {} })
  after.marks.open()
  second.holdForPlan(app.apart())
  assert.deepEqual(app.marks(), groups)
  const { main, own } = play(sent)
  assert.equal(main, 0)
  assert.ok(own > 0.01)
  assert.deepEqual(app.save(), json)
  // A return can be marked by itself. What feeds it still plays in Main.
  const hall = tracks.find((t) => t.name === 'Reverb').id
  const wet = play([{ what: 1, marks: [hall] }])
  assert.ok(wet.main > 0.01 && wet.own > 0.0001)
})

test('the marks belong to their song in this browser', () => {
  const storage = memory()
  const a = page(storage, { values: { second: HEADPHONES } })
  a.ids = [4, 9]
  a.marks.keep()
  a.marks.copy(3, 5)
  const b = page(storage, { song: 5 })
  b.marks.open()
  assert.deepEqual(b.ids, [4, 9])
  // The settings had lost the headphones. Without them the marked tracks would play in Main.
  assert.deepEqual(b.values.second, HEADPHONES)
  // But a person can want none.
  const none = page(storage, { song: 5, values: { second: null } })
  none.marks.open()
  assert.equal(none.values.second, null)
  b.marks.remove(5)
  b.song = 6
  b.marks.open()
  assert.deepEqual([b.ids, Object.keys(storage.kept).length, b.said], [[], 1, ''])
})

test('with marks that cannot be read nothing starts by itself, until a person presses Play', () => {
  const damaged = ['{', '{"marks":[1,"2"]}', 'null', '{"marks":[-1]}'].map((text) => memory({ 'bloodline.listen-first:3': text }))
  const closed = { ...memory(), getItem() { throw Error('denied') } }
  for (const storage of [...damaged, closed]) {
    const p = page(storage)
    p.marks.open()
    assert.equal(p.marks.mayStart(), false)
    assert.match(p.said, /Listen first/)
    p.marks.started()
    assert.deepEqual([p.marks.mayStart(), p.said], [true, ''])
  }
  const p = page({ ...memory(), setItem() { throw Error('full') } })
  p.marks.open()
  assert.equal(p.marks.mayStart(), true)
  p.ids = [1]
  p.marks.keep()
  assert.match(p.said, /could not be stored/)
})
