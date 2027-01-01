import assert from 'node:assert/strict'
import test from 'node:test'
import { createPictureStore, onPicture, paintPicture, warmPicture } from './blood-ui/pictures.js'

const ink = (drawn) => ({
  drawImage(image, sx, sy, sw, sh, x, y, w, h) {
    drawn.push({ name: image.name, sy, sh, x, y, w, h })
  },
})

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('batches picture notifications so opening paints once after all in-flight strips arrive, then reuses cached strips', async () => {
  const store = createPictureStore(1024 * 1024)
  const pending = new Map()
  const fetches = []
  const decodes = []
  let repaints = 0
  const stop = onPicture(() => { repaints++ })
  const options = {
    store,
    loader: async (url) => {
      const name = url.pathname.split('/').pop().replace('.webp', '')
      fetches.push(name)
      const gate = deferred()
      pending.set(name, gate)
      await gate.promise
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }
    },
    decode: async () => {
      const name = decodes.length === 0 ? 'b' : 'a'
      decodes.push(name)
      return { name, width: 10, height: 40, close() {} }
    },
  }
  const drawn = []
  paintPicture(ink(drawn), { text: '\u0003strip-a-2 1', x: 1, y: 2, w: 10, h: 20 }, options)
  paintPicture(ink(drawn), { text: '\u0003strip-b-2 0', x: 3, y: 4, w: 10, h: 20 }, options)
  paintPicture(ink(drawn), { text: '\u0003strip-a-2 0', x: 5, y: 6, w: 10, h: 20 }, options)
  assert.deepEqual(fetches, ['strip-a-2', 'strip-b-2'])
  assert.equal(drawn.length, 0)

  // Finish the second picture first; no repaint should fire yet.
  pending.get('strip-b-2').resolve()
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(repaints, 0)

  // Finish the remaining picture; exactly one repaint fires.
  pending.get('strip-a-2').resolve()
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(repaints, 1)

  // Reopening paints immediately from cache without fetching or decoding again.
  paintPicture(ink(drawn), { text: '\u0003strip-a-2 1', x: 0, y: 0, w: 10, h: 20 }, options)
  paintPicture(ink(drawn), { text: '\u0003strip-b-2 0', x: 0, y: 0, w: 10, h: 20 }, options)
  assert.equal(drawn.length, 2)
  assert.equal(fetches.length, 2)
  assert.equal(decodes.length, 2)
  stop()
})

test('a reopened window paints while the closed window still has a pending decode', async (t) => {
  // Each document gets its own module instance and the same song-page store.
  const old = await import('./blood-ui/pictures.js?retired')
  const store = createPictureStore()
  const gate = deferred()
  const loader = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })
  const knob = { text: '\u0003knob-1 0', x: 0, y: 0, w: 10, h: 10 }
  old.paintPicture(ink([]), knob, { store, loader, decode: () => gate.promise })

  let repaints = 0
  t.after(onPicture(() => { repaints++ }))
  const image = { name: 'new', width: 10, height: 10 }
  const options = { store, loader, decode: async () => image }
  const drawn = []
  paintPicture(ink(drawn), knob, options)
  await new Promise(setImmediate)
  assert.equal(repaints, 1)
  paintPicture(ink(drawn), knob, options)
  assert.equal(drawn[0].name, 'new')

  // A late duplicate must leave the live strip and byte count intact.
  let closed = false
  gate.resolve({ ...image, name: 'old', close() { closed = true } })
  await new Promise(setImmediate)
  assert.ok(closed)
  assert.equal(store.strips.get('knob-1').image, image)
  assert.equal(store.bytes, 400)
  assert.equal(repaints, 1)
})

test('evicts least-recently-used decoded pictures when memory budget is exceeded', async () => {
  // Each 10x10 RGBA image uses 400 bytes; budget fits two images.
  const store = createPictureStore(800)
  const closed = []
  const options = (name) => ({
    store,
    loader: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }),
    decode: async () => ({ name, width: 10, height: 10, close() { closed.push(name) } }),
  })
  const drawn = []
  paintPicture(ink(drawn), { text: '\u0003one-1 0', x: 0, y: 0, w: 10, h: 10 }, options('one'))
  paintPicture(ink(drawn), { text: '\u0003two-1 0', x: 0, y: 0, w: 10, h: 10 }, options('two'))
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(store.bytes, 800)

  // Touch 'one' so 'two' becomes least recently used.
  paintPicture(ink(drawn), { text: '\u0003one-1 0', x: 0, y: 0, w: 10, h: 10 }, options('one'))

  paintPicture(ink(drawn), { text: '\u0003three-1 0', x: 0, y: 0, w: 10, h: 10 }, options('three'))
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(closed, ['two'])
  assert.ok(store.strips.has('one-1'))
  assert.ok(!store.strips.has('two-1'))
  assert.ok(store.strips.has('three-1'))
  assert.equal(store.bytes, 800)
})

test('does not repaint when the only missing picture fails to load', async () => {
  const store = createPictureStore(1024)
  let repaints = 0
  const stop = onPicture(() => { repaints++ })
  const warnings = []
  const origWarn = console.warn
  console.warn = (msg) => warnings.push(msg)
  try {
    paintPicture(ink([]), { text: '\u0003missing-1 0', x: 0, y: 0, w: 10, h: 10 }, {
      store,
      loader: async () => ({ ok: false, arrayBuffer: async () => null }),
      decode: async () => { throw Error('should not decode') },
    })
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(repaints, 0)
    assert.equal(store.strips.has('missing-1'), false)
    assert.equal(warnings.length, 1)
  } finally {
    console.warn = origWarn
    stop()
  }
})

test('a warmed knob is available on the first paint without another request', async () => {
  const store = createPictureStore()
  const drawn = []
  let requests = 0
  const options = {
    store,
    async loader() {
      requests++
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }
    },
    decode: async () => ({ name: 'cream', width: 32, height: 2048 }),
  }
  await warmPicture(store, 'knob-cream-64', options)
  paintPicture(ink(drawn), { text: '\u0003knob-cream-64 2', x: 0, y: 0, w: 32, h: 32 }, options)
  assert.deepEqual(drawn, [{ name: 'cream', sy: 64, sh: 32, x: 0, y: 0, w: 32, h: 32 }])
  assert.equal(requests, 1)
})

test('a window waits for a knob that the song page is still warming, and loads it itself if that fails', async (t) => {
  for (const fails of [false, true]) {
    const store = createPictureStore()
    const gate = deferred()
    let requests = 0
    const options = {
      store,
      async loader() {
        if (++requests === 1) await gate.promise
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }
      },
      decode: async () => ({ name: 'steel', width: 32, height: 2048 }),
    }
    const knob = { text: '\u0003knob-steel-64 0', x: 0, y: 0, w: 32, h: 32 }
    const drawn = []
    let repaints = 0
    t.after(onPicture(() => { repaints++ }))
    warmPicture(store, 'knob-steel-64', options)
    warmPicture(store, 'knob-steel-64', options)
    paintPicture(ink(drawn), knob, options)
    await new Promise(setImmediate)
    assert.deepEqual([requests, repaints], [1, 0])
    if (fails) gate.reject(Error('offline'))
    else gate.resolve()
    await new Promise(setImmediate)
    paintPicture(ink(drawn), knob, options)
    assert.deepEqual([requests, repaints, drawn.length], [fails ? 2 : 1, 1, 1])
  }
})
