import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { EV } from './blood-ui/abi.js'
import { openWindow } from './blood-ui/window.js'
import { openFace } from './face-window.js'
import { lend } from './wasm.js'

test('a long knob turn sends each edit and leaves the song panel current on release', async t => {
  const setup = {
    window: {}, innerWidth: 1440, innerHeight: 900,
    document: { createElement: () => ({ style: {}, contentWindow: { focus() {} }, remove() {} }), body: { append() {} } },
  }
  Object.assign(globalThis, setup)
  const page = await openWindow(await readFile(new URL('../dist/app.wasm', import.meta.url)), 1440, 900, false)
  t.after(() => {
    window.faceLink?.close()
    page.close()
    for (const key of Object.keys(setup)) delete globalThis[key]
  })
  const { exports: x, handle } = page
  let now = 0, draws = 0, panel
  const bright = frame => frame.controls.find(c => c.name === 'Bright').value
  const run = name => assert.ok(lend(x, [new TextEncoder().encode(name)], (p, n) => x.app_run(handle, p, n)))
  run('Add instrument track')
  run('Use instrument: Bloodsynth')
  const initial = bright(page.step(++now))
  const sent = new Set()
  const update = () => sent.add(x.app_revision(handle))
  page.wake = () => {
    draws++
    panel = bright(page.step(++now))
    update()
  }
  openFace(page, x.app_face_selected(handle), { update })
  const link = window.faceLink
  const face = await openWindow(link.app, link.size.width, link.size.height, false)
  link.ready({ listenFor() {}, close: face.close }, { title() {} })
  const turn = (kind, y) => {
    const frame = face.step(now += 16, kind, 0, 306 * 16, y * 16)
    link.onFrame()
    return bright(frame)
  }
  assert.equal(turn(0, 460), initial)
  turn(EV.down, 460)
  draws = 0
  sent.clear()
  for (let y = 459; y >= 430; y--) turn(EV.move, y)
  assert.ok(draws < 5, `${draws} panel drawings during 30 moves`)
  assert.equal(sent.size, 30)
  const final = turn(EV.up, 430)
  assert.notEqual(final, initial)
  assert.equal(panel, final)
  run('Undo')
  assert.equal(bright(page.step(++now)), initial)
})
