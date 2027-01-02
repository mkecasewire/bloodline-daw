import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { beside, cutOut, close, drag, facing, openFace, resized } from './face-window.js'

const storage = () => ({ items: {}, getItem(key) { return this.items[key] ?? null }, setItem(key, value) { this.items[key] = value } })

test('each call of the window puts it in front and the song back, also after a fault', () => {
  const calls = []
  const own = facing({
    memory: {}, blood_alloc: () => 1, blood_free() {},
    app_face_front: (handle, on) => calls.push(`front ${on}`),
    app_face_open: () => true, app_face_close: () => true,
    step_surface: () => { calls.push('step'); return 1 },
    read_surface_quads: () => { throw Error('fault') },
    app_revision: () => 1,
  }, 7n, 3, false)
  assert.equal(own.step_surface(7n), 1)
  assert.throws(() => own.read_surface_quads(7n), /fault/)
  assert.deepEqual(calls, ['front 1', 'step', 'front 0', 'front 1', 'front 0'])
  assert.equal(own.open_surface(760, 400), 7n)
  assert.equal(own.app_revision, undefined)
})

test('a frame that is read together puts the window in front once, also when a part of it fails', () => {
  const calls = []
  const own = facing({
    app_face_front: (handle, on) => { calls.push(on); return true }, app_face_close: () => true,
    step_surface: () => { calls.push('step'); return 1 }, read_surface_text: () => { calls.push('text'); return 2 },
    read_surface_quads: () => { throw Error('fault') },
  }, 7n, 3, false)
  assert.equal(own.together(() => own.step_surface() + own.read_surface_text()), 3)
  assert.deepEqual(calls.splice(0), [1, 'step', 'text', 0])
  assert.throws(() => own.together(() => own.read_surface_quads()), /fault/)
  assert.deepEqual(calls.splice(0), [1, 0])
  own.step_surface()
  assert.deepEqual(calls.splice(0), [1, 'step', 0])
  own.close_surface()
  assert.equal(own.together(() => own.step_surface()), 0)
  assert.deepEqual(calls, [])
})

test('every surface call gives the page back after an exception, and retired surfaces cannot act', () => {
  const methods = ['step_surface', 'edit_surface', 'read_surface_controls', 'app_cursor', 'app_pointer', 'app_held', 'app_face_info', 'app_face_keys', 'app_face_layout', 'app_face_action', 'app_face_waits']
  let front = false, closed = 0
  const own = facing({
    ...Object.fromEntries(methods.map(name => [name, () => { assert.ok(front); throw Error(name) }])),
    app_face_front(h, on) { front = !!on; return true },
    app_face_close() { closed++ },
  }, 1n, 1, false)
  for (const method of methods) {
    assert.throws(() => own[method](), new RegExp(method))
    assert.equal(front, false)
  }
  own.close_surface()
  own.close_surface()
  assert.equal(closed, 1)
  assert.equal(own.step_surface(), 0)
})

test('all corners keep the opposite point and proportions, and a drag can end outside', () => {
  const start = { left: 300, top: 280, width: 800, height: 500 }
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const west = corner.includes('w'), north = corner.includes('n')
    const end = resized(start, corner, west ? -80 : 80, north ? -40 : 40, { width: 800, height: 400 }, 100, 2)
    assert.deepEqual(end, { left: west ? 220 : 300, top: north ? 240 : 280, width: 880, height: 540 })
  }
  const node = new EventTarget()
  node.setPointerCapture = id => assert.equal(id, 3)
  const send = (name, pointerId = 3) => node.dispatchEvent(Object.assign(new Event(name), { pointerId }))
  let moves = 0, ends = 0
  drag(node, { pointerId: 3 }, () => moves++, () => ends++)
  send('pointerup', 9)
  send('pointermove')
  send('lostpointercapture')
  send('pointerup')
  send('pointermove')
  assert.deepEqual([moves, ends], [1, 1])
})

test('open, detach, return, detach, close and reopen, with no hidden-page frame needed for edits', t => {
  let poll, attached, front, focused = 0, stops = 0, edits = 0, retired = 0
  const pages = []
  const setup = {
    window: { focus() { focused++ }, open() {
      const out = { location: { replace(url) { assert.equal(url, 'face.html') } }, close() { this.closed = true }, focus() { focused++ } }
      pages.push(out)
      return out
    } },
    document: {
      activeElement: { isConnected: true, focus() { focused++ } },
      createElement() { return { style: {}, remove() { attached = false }, contentWindow: { focus() { focused++ } } } },
      body: { append() { attached = true } },
    },
    innerWidth: 1200, innerHeight: 800,
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  t.mock.method(globalThis, 'setInterval', work => { poll = work })
  const x = {
    memory: { buffer: new ArrayBuffer(512) }, blood_alloc: () => 8, blood_free() {},
    app_face_front(h, on) { front = on; return true },
    app_face_open: () => true, app_face_close() { retired++ },
    app_face_size: () => (800 << 16) + 400, app_face_selected: () => 1, app_shortcuts: () => 0,
    app_page_waits: () => false, app_floating_panels: () => 0,
    app_face_waits: () => !!front, app_face_keys: () => 5n, app_face_layout: () => 27n,
    app_face_info(h, ptr) {
      const data = new TextEncoder().encode('1 5 3\nKick maker\nBright')
      new Uint8Array(x.memory.buffer, ptr, data.length).set(data)
      return data.length
    },
  }
  const ui = { handle: 2n, exports: x, wake() {} }
  function ready() {
    const { app } = window.faceLink
    assert.equal(app.open_surface(800, 400), 2n)
    window.faceLink.listen(pages)
    window.faceLink.ready({ listenFor() {}, close: app.close_surface }, {
      title(name, sound) { assert.deepEqual([name, sound], ['Kick maker', 'Bright']) },
      stopped() { stops++ }, keys(bits, layout) { assert.equal(bits, 5n); assert.equal(layout, 27n) },
    })
  }
  let listening = 0
  const listen = (page) => {
    assert.equal(page, pages)
    listening++
    return () => listening--
  }
  openFace(ui, 1, { update() { edits++ }, listen })
  ready()
  assert.equal(focused, 1, 'manual open focuses the instrument')
  assert.ok(attached)
  window.faceLink.wake()
  window.faceLink.detach()
  ready()
  assert.ok(!attached)
  assert.equal(listening, 1)
  window.faceLink.onFrame()
  assert.equal(edits, 1)
  assert.equal(focused, 2, 'detaching focuses the popup')
  openFace(ui, 1)
  assert.equal(focused, 3, 'opening again raises the popup')
  window.faceLink.detach()
  ready()
  assert.ok(pages[0].closed && attached)
  window.faceLink.detach()
  ready()
  pages[1].close()
  poll()
  assert.equal(window.faceLink, undefined)
  assert.equal(retired, 4)
  assert.equal(listening, 0)
  openFace(ui, 1)
  ready()
  window.faceLink.close('The song stopped')
  assert.equal(stops, 1)
  close()
  assert.equal(retired, 5)
})

test('pinned face key switches the shared live route to A and restores selected B on release or close', t => {
  Object.assign(globalThis, {
    window: {}, innerWidth: 1200, innerHeight: 800,
    document: { createElement: () => ({ style: {}, remove() {} }), body: { append() {} } },
  })
  t.after(() => { for (const key of ['window', 'document', 'innerWidth', 'innerHeight']) delete globalThis[key] })
  const a = { id: 1, effects: [], layers: [], fingers: true }
  const b = { id: 2, effects: ['Chord'], layers: [1], fingers: false }
  let route = b
  const x = {
    app_page_waits: () => false, app_floating_panels: () => 0, app_face_selected: () => b.id, app_face_size: () => (900 << 16) + 520,
    app_face_key(h, down) { route = down ? a : b; return true },
  }
  const played = []
  openFace({ exports: x, handle: 1n, wake() {} }, a.id, { press: pitch => played.push([pitch, route]) })
  const face = window.faceLink
  face.pin()
  face.play(60)
  face.play(62)
  face.play(null)
  face.play(64)
  face.close()
  assert.deepEqual(played, [[60, a], [62, a], [null, b], [64, a], [null, b]])
  assert.equal(route, b)
})

test('automatic windows fit above the panel, respect Pin and leave the keyboard in the song', t => {
  const song = new EventTarget()
  const announces = []
  const track = { isConnected: true, focus() { document.activeElement = this } }
  let focused = 0, attached = false, available = 250, selected = 1
  const frame = { style: {}, remove() { attached = false }, contentWindow: { focus() { focused++ } } }
  const setup = {
    window: song, innerWidth: 1280, innerHeight: 900, localStorage: storage(),
    document: { activeElement: track, createElement: () => frame, body: { append() { attached = true } } },
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  const x = {
    memory: { buffer: new ArrayBuffer(512) }, blood_alloc: () => 8, blood_free() {},
    app_face_space: () => 40 * 2 ** 32 + 1032 * 65536 + available,
    app_page_waits: () => false, app_floating_panels: () => 0,
    app_face_size: (_, id) => id === 2 ? (1000 << 16) + 446 : (1152 << 16) + 700, app_face_selected: () => selected,
    app_face_front: () => true, app_shortcuts: () => 0,
    app_face_info(h, ptr) {
      const data = new TextEncoder().encode('1 1 1\nSynth\nSound')
      new Uint8Array(x.memory.buffer, ptr, data.length).set(data)
      return data.length
    },
  }
  const ui = { handle: 2n, exports: x, wake() {}, announce(text) { announces.push(text) } }
  const said = []
  const say = text => said.push(text)
  for (let i = 0; i < 3; i++) openFace(ui, 1, { automatic: true, say })
  assert.equal(song.faceLink, undefined)
  assert.equal(said.length, 2, 'the reason is not repeated for ever')
  available = 540
  openFace(ui, 1, { automatic: true })
  assert.ok(attached)
  const link = song.faceLink
  link.ready({ listenFor() {}, close() {} }, {
    title() {}, focus() { focused++; document.activeElement = frame },
  })
  assert.equal(document.activeElement, track)
  assert.deepEqual(announces, ['Synth instrument window opened. F6 to enter.'])
  const { left, top, width, height } = frame.style
  assert.ok(parseFloat(width) >= 1152 * 0.7 && parseFloat(left) + parseFloat(width) < 1032)
  assert.ok(parseFloat(top) > 40 && parseFloat(top) + parseFloat(height) < 580)
  openFace(ui, 1, { automatic: true })
  link.pin()
  openFace(ui, 2, { automatic: true })
  assert.equal(focused, 0)
  for (const key of [' ', 'a']) assert.ok(song.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key })))
  assert.ok(attached)
  assert.equal(announces.length, 1)
  assert.equal(song.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'F6' })), false)
  assert.equal(document.activeElement, frame)
  link.song()
  assert.equal(document.activeElement, track)
  openFace(ui, 1)
  assert.equal(focused, 2)
  const escape = () => song.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }))
  assert.equal(escape(), false)
  assert.ok(!attached && !song.faceLink)
  assert.equal(document.activeElement, track)
  assert.equal(escape(), true)

  available = 450
  selected = 2
  openFace(ui, 2, { automatic: true })
  assert.ok(attached)
  selected = 1
  song.faceLink.wake()
  assert.ok(!attached && !song.faceLink, 'following the taller instrument leaves the panel accessible')
  openFace(ui, 1)
  assert.ok(attached, 'Window can still open the taller instrument explicitly')
  song.faceLink.close()
})

test('the window of an effect has no keys and stays when another track or instrument is opened', t => {
  const frame = { style: {}, remove() {} }
  const setup = {
    window: new EventTarget(), innerWidth: 1280, innerHeight: 800, localStorage: storage(),
    document: { createElement: () => frame, body: { append() {} } },
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  let selected = 1, opened
  const x = {
    memory: { buffer: new ArrayBuffer(512) }, blood_alloc: () => 8, blood_free() {},
    app_face_space: () => 40 * 2 ** 32 + 1200 * 65536 + 760, app_face_effect: (_, id) => id === 7,
    app_floating_panels: () => 0, app_page_waits: () => false, app_face_size: () => (960 << 16) + 600, app_face_selected: () => selected,
    app_face_front: () => true, app_face_open(h, id) { opened = id; return true }, app_face_close: () => true, app_shortcuts: () => 0,
    app_face_keys: () => 0n, app_face_layout: () => 0n, app_face_waits: () => false,
    app_face_info(h, ptr) {
      const data = new TextEncoder().encode('7 4 1\nCompressor\n')
      new Uint8Array(x.memory.buffer, ptr, data.length).set(data)
      return data.length
    },
  }
  openFace({ exports: x, handle: 2n, wake() {} }, 7)
  const link = window.faceLink
  link.app.open_surface(960, 600)
  link.ready({ listenFor() {}, close() {}, wake() {} }, { title() {}, focus() {}, keys() {} })
  assert.ok(link.hidden)
  assert.equal(parseFloat(frame.style.height), 636)
  assert.equal(frame.title, 'Compressor effect window')
  selected = 2
  link.wake()
  openFace({ exports: x, handle: 2n, wake() {} }, 2, { automatic: true })
  assert.equal(frame.title, 'Compressor effect window')
  assert.equal(opened, 7)
  link.close()
})

test('a page question gets focus and Escape without retiring or moving the floating instrument', t => {
  const song = new EventTarget()
  let waiting = false, mounted = 0, removed = 0
  const frame = { style: {}, remove() { removed++ } }
  const surface = { focus() { document.activeElement = surface } }
  const setup = {
    window: song, innerWidth: 1280, innerHeight: 720,
    document: {
      createElement: () => frame, body: { append() { mounted++ } },
      getElementById: id => id === 'surface' ? surface : null,
    },
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  const x = {
    app_face_size: () => (800 << 16) + 400, app_face_selected: () => 1,
    memory: { buffer: new ArrayBuffer(1024) }, blood_alloc: () => 8, blood_free() {}, app_floating_panels: () => 0,
    app_page_waits: () => waiting, app_face_key: () => true,
  }
  const notes = []
  openFace({ exports: x, handle: 2n, wake() {} }, 1, { press: pitch => notes.push(pitch) })
  const face = song.faceLink
  const place = { ...frame.style }
  const escape = () => song.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }))
  document.activeElement = frame
  face.play(60)
  waiting = true
  face.wake()
  assert.equal(frame.style.visibility, 'hidden')
  assert.equal(document.activeElement, surface)
  assert.ok(escape())
  assert.equal(song.faceLink, face)
  waiting = false
  face.wake()
  assert.deepEqual(frame.style, { ...place, visibility: '' })
  assert.deepEqual([mounted, removed], [1, 0])
  assert.deepEqual(notes, [60])
  assert.equal(escape(), false)
  assert.equal(removed, 1)
  assert.deepEqual(notes, [60, null])
})

test('the floating window leaves out the corner with the messages of the song, and only while there are any', t => {
  let size = 0
  const song = new EventTarget()
  const frame = { style: {}, contentWindow: {}, remove() {}, getBoundingClientRect: () => ({ left: 400, top: 200, width: 800, height: 400 }) }
  const setup = {
    window: song, innerWidth: 1280, innerHeight: 720, localStorage: storage(), addEventListener() {}, removeEventListener() {},
    document: { createElement: () => frame, body: { append() {} } },
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  const x = {
    memory: { buffer: new ArrayBuffer(1024) }, blood_alloc: () => 8, blood_free() {}, app_floating_panels: () => 0,
    app_face_size: () => (800 << 16) + 400, app_face_selected: () => 1, app_page_waits: () => false, app_toasts_size: () => size,
  }
  openFace({ exports: x, handle: 2n, wake() {} }, 1)
  const face = song.faceLink
  size = 380 * 65536 + 200
  face.wake()
  const [left, top] = [parseFloat(frame.style.left), parseFloat(frame.style.top)]
  assert.equal(covers(frame.style.clipPath, 900 - left + 2, 520 - top + 2), false)
  assert.ok(covers(frame.style.clipPath, 900 - left - 2, 520 - top + 2) && covers(frame.style.clipPath, 900 - left + 2, 520 - top - 2))
  // Too low to reach the window.
  size = 380 * 65536 + 100
  face.wake()
  assert.equal(frame.style.clipPath, '')
  size = 0
  face.wake()
  assert.equal(frame.style.clipPath, '')
})

test('each front lies inside a small page with readable texts, and a window put by hand comes back inside', t => {
  const app = new URL('../app/', import.meta.url)
  const sizes = readdirSync(app).filter(name => /^face_\w+\.blood$/.test(name) && !name.endsWith('_tests.blood'))
    .flatMap(name => [...readFileSync(new URL(name, app), 'utf8').matchAll(/_FACE: \(f64, f64\) = \((\d+)\.0, (\d+)\.0\)/g)])
    .map(([, width, height]) => [Number(width), Number(height)])
  assert.ok(sizes.length > 40)
  const song = new EventTarget(), frame = { style: {}, remove() {} }
  const setup = {
    window: song, innerWidth: 1280, innerHeight: 600, localStorage: storage(),
    document: { createElement: () => frame, body: { append() {} } },
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  let size
  const x = {
    memory: { buffer: new ArrayBuffer(512) }, blood_alloc: () => 8, blood_free() {},
    app_page_waits: () => false, app_face_size: () => size[0] * 65536 + size[1], app_face_selected: () => 1,
    app_face_front: () => true, app_shortcuts: () => 0,
    app_face_info(h, ptr) {
      const data = new TextEncoder().encode('1 1 1\nSynth\nSound')
      new Uint8Array(x.memory.buffer, ptr, data.length).set(data)
      return data.length
    },
  }
  const ui = { handle: 2n, exports: x, wake() {} }
  const box = () => Object.fromEntries(['left', 'top', 'width', 'height'].map(name => [name, parseFloat(frame.style[name])]))
  const inside = () => {
    const { left, top, width, height } = box()
    assert.ok(left >= 0 && top >= 0 && left + width <= innerWidth && top + height <= innerHeight, `${size} at ${Object.values(box())}`)
    assert.ok(width >= Math.floor(size[0] * 0.7), `${size} is ${width} wide`)
  }
  const show = () => {
    openFace(ui, 1)
    song.faceLink.ready({ listenFor() {}, close() {} }, { title() {}, focus() {} })
  }
  for (size of sizes) {
    show()
    inside()
    song.faceLink.close()
  }
  globalThis.innerHeight = 1000
  size = [1152, 700]
  show()
  song.faceLink.nudge(60, 130)
  const put = box()
  for (const [width, height] of [[1280, 600], [1024, 640]]) {
    Object.assign(globalThis, { innerWidth: width, innerHeight: height })
    song.dispatchEvent(new Event('resize'))
    inside()
  }
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 1000 })
  song.dispatchEvent(new Event('resize'))
  assert.deepEqual(box(), put)
  song.faceLink.close()
})

// Whether a point of the window shows the window and not the hole in it.
function covers(shape, x, y) {
  if (!shape) return true
  const boxes = [...shape.matchAll(/M(-?\d+) (-?\d+)H(-?\d+)V(-?\d+)/g)].map(m => m.slice(1).map(Number))
  return boxes.filter(([l, t, r, b]) => x >= l && x < r && y >= t && y < b).length % 2 === 1
}

test('crossing panels are both seen through the window', () => {
  const box = { width: 400, height: 300, left: 100, top: 50 }
  const shape = cutOut(box, [{ left: 150, top: 100, right: 300, bottom: 200 }, { left: 250, top: 150, right: 600, bottom: 260 }])
  for (const [x, y, seen] of [[10, 10, true], [60, 60, false], [170, 120, false], [380, 200, false], [420, 200, false], [60, 180, true]]) assert.equal(covers(shape, x, y), seen)
  assert.equal(cutOut(box, [{ left: 600, top: 100, right: 700, bottom: 200 }]), '')
  const page = { top: 60, width: 1000, height: 700 }
  const keys = [{ left: 50, top: 400, right: 950, bottom: 690 }]
  assert.deepEqual(beside({ left: 200, top: 200, width: 500, height: 300 }, keys, page), { left: 200, top: 92, right: 700, bottom: 392 })
  assert.equal(beside({ left: 200, top: 200, width: 500, height: 500 }, keys, page), undefined)
})

test('what was opened last lies in front, and a press on the window or on a panel changes that', t => {
  const song = new EventTarget(), inside = new EventTarget()
  const frame = { style: {}, remove() {}, contentWindow: inside }
  let drawn = [], film
  const setup = {
    window: song, innerWidth: 1280, innerHeight: 720, localStorage: { getItem: () => '{"1":{"left":200,"top":300}}', setItem() {} },
    document: { activeElement: null, createElement: () => frame, body: { append() {} }, getElementById: id => id === 'film' ? film : null },
  }
  Object.assign(globalThis, setup)
  t.after(() => { for (const key of Object.keys(setup)) delete globalThis[key] })
  const x = {
    memory: { buffer: new ArrayBuffer(2048) }, blood_alloc: () => 8, blood_free() {},
    app_page_waits: () => false, app_face_size: () => (800 << 16) + 300, app_face_selected: () => 1,
    app_face_front: () => true, app_shortcuts: () => 0, app_face_key: () => true,
    app_face_keys: () => 0n, app_face_layout: () => 0n, app_face_waits: () => false,
    app_face_info(h, ptr) {
      const data = new TextEncoder().encode('1 1 1\nPiano\nSound')
      new Uint8Array(x.memory.buffer, ptr, data.length).set(data)
      return data.length
    },
    app_floating_panels(h, ptr) {
      if (ptr) new Float64Array(x.memory.buffer, ptr, drawn.length).set(drawn)
      return drawn.length
    },
  }
  const notes = []
  openFace({ exports: x, handle: 2n, wake() {} }, 1, { press: pitch => notes.push(pitch) })
  const link = song.faceLink
  link.ready({ listenFor() {}, close() {} }, { title() {}, keys() {}, focus() {} })
  link.wake()
  const seen = (px, py) => covers(frame.style.clipPath, px - 200, py - 300)
  const press = (at, clientX, clientY) => at.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX, clientY }))
  assert.ok(seen(500, 500))
  link.play(60)
  drawn = [0, 190, 430, 900, 260]
  link.wake()
  assert.ok(!seen(500, 500) && seen(500, 350), 'the keyboard is in front where it lies')
  assert.equal(frame.style.left, '200px', 'a window put by hand stays')
  link.wake()
  press(inside, 10, 10)
  assert.ok(seen(500, 500), 'the window is back in front')
  link.wake()
  assert.ok(seen(500, 500))
  press(song, 1050, 500)
  assert.ok(!seen(500, 500), 'a press on the rest of the keyboard brings it back')
  drawn = []
  film = { hidden: false, getBoundingClientRect: () => ({ left: 300, top: 320, right: 600, bottom: 420 }) }
  link.wake()
  assert.ok(seen(500, 500) && !seen(500, 350), 'the keyboard is gone and the video is in front')
  assert.deepEqual(notes, [60], 'the held key still sounds')
  link.close()
})
