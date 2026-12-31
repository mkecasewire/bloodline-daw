import assert from 'node:assert/strict'
import test from 'node:test'
import { facing } from './face-window.js'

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
