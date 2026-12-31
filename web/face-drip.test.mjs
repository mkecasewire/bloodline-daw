import assert from 'node:assert/strict'
import test from 'node:test'
import { dripFront } from './face-drip.js'

function pageWith(kept) {
  const put = [], frames = [], store = new Map(kept === undefined ? [] : [['bloodline-drip-look', String(kept)]])
  const canvas = { dataset: {}, setAttribute() {}, getContext: () => ({ putImageData: (image, x, y) => put.push([x, y, image.width, image.height]) }) }
  const page = {
    devicePixelRatio: 2, performance: { now: () => page.time }, time: 1000,
    localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) },
    document: { documentElement: { dataset: {} }, createElement: () => canvas },
    requestAnimationFrame: (call) => frames.push(call),
    ImageData: class { constructor(data, width, height) { assert.equal(data.length, width * height * 4); Object.assign(this, { width, height }) } },
  }
  const surface = { prepended: 0, prepend() { this.prepended++ }, getBoundingClientRect: () => ({ width: 100, height: 50 }) }
  return { page, surface, canvas, put, frames, store }
}

function appWith(answers) {
  const memory = { buffer: new ArrayBuffer(200000) }
  const app = {
    memory, taken: 0, look: 1, asked: [],
    blood_alloc: () => (++app.taken) * 1024, blood_free: () => { app.taken-- },
    read_surface_drip(handle, w, h, dt, still, list) {
      app.asked.push([w, h])
      const { next, places } = answers.shift()
      new Int32Array(memory.buffer, list, places.length).set(places)
      return next * 256 + places.length / 4
    },
    read_surface_drip_pixels: () => 1,
    read_surface_drip_look: (handle, look) => (look < 3 ? (app.look = look) : app.look),
  }
  return app
}

test('only places that changed are copied, and nothing runs once the front rests', () => {
  const { page, surface, put, frames } = pageWith()
  const app = appWith([{ next: 2, places: [0, 0, 200, 100] }, { next: 0, places: [10, 20, 30, 40, 5, 6, 7, 8] }])
  dripFront(surface, { page })({ exports: app, handle: 1n })
  assert.deepEqual([app.asked[0], put, frames.length, surface.prepended], [[200, 100], [[0, 0, 200, 100]], 1, 1])
  frames.shift()()
  assert.deepEqual([put.slice(1), frames.length, app.taken], [[[10, 20, 30, 40], [5, 6, 7, 8]], 0, 0])
})

test('the front hides on the page of the sounds, and dances at 30 pictures a second', () => {
  const { page, surface, canvas, frames } = pageWith()
  const app = appWith([{ next: 1, places: [] }, { next: 3, places: [] }])
  dripFront(surface, { page })({ exports: app, handle: 1n })
  page.time += 16
  frames.shift()()
  assert.equal(app.asked.length, 1)
  page.time += 16
  frames.shift()()
  assert.deepEqual([app.asked.length, canvas.hidden, frames.length], [2, true, 0])
})

test('the chosen look comes back, and a new one is kept', () => {
  const { page, surface, store } = pageWith(2)
  const app = appWith([{ next: 0, places: [] }, { next: 0, places: [] }])
  const front = dripFront(surface, { page })
  front({ exports: app, handle: 1n })
  assert.equal(app.look, 2)
  app.look = 0
  front({ exports: app, handle: 1n })
  assert.equal(store.get('bloodline-drip-look'), '0')
})
