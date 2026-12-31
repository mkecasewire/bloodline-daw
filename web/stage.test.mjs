import assert from 'node:assert/strict'
import test from 'node:test'
import { createStageView, pressOf, stayAwake } from './stage.js'

function screen() {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const locks = []
  const nav = { wakeLock: { async request() {
    const lock = Object.assign(new EventTarget(), { held: true, async release() { this.held = false; this.dispatchEvent(new Event('release')) } })
    locks.push(lock)
    return lock
  } } }
  return { page, nav, locks }
}

test('the screen stays awake until the view closes, also after the page was hidden', async () => {
  const { page, nav, locks } = screen()
  const awake = stayAwake(nav, page)
  await awake.on()
  assert.equal(locks.length, 1)
  await locks[0].release()
  page.dispatchEvent(new Event('visibilitychange'))
  await new Promise(setImmediate)
  assert.equal(locks.length, 2)
  await awake.off()
  assert.equal(locks[1].held, false)
  page.dispatchEvent(new Event('visibilitychange'))
  await new Promise(setImmediate)
  assert.equal(locks.length, 2)
  // Closed before the browser answered.
  const asked = awake.on()
  awake.off()
  await asked
  assert.equal(locks[2].held, false)
  await stayAwake({}, page).on()
})

test('a pedal counts once on its way down, and a released pad does not', () => {
  const down = new Set()
  const pedal = (value) => pressOf('a', [176, 64, value], down)
  assert.equal(pedal(20), undefined)
  assert.equal(pedal(70), '["a",176,64]')
  assert.equal(pedal(127), undefined)
  assert.equal(pedal(0), undefined)
  assert.ok(pedal(127))
  assert.equal(pressOf('a', [144, 36, 90], down), '["a",144,36]')
  assert.equal(pressOf('a', [144, 36, 0], down), undefined)
  assert.equal(pressOf('a', [224, 0, 90], down), undefined)
})

test('only the pad of the set list goes on, only while the view is open', async () => {
  const port = Object.assign(new EventTarget(), { id: 'a' })
  const midi = Object.assign(new EventTarget(), { inputs: new Map([['a', port]]) })
  let went = 0
  const send = (...data) => port.dispatchEvent(Object.assign(new Event('midimessage'), { data }))
  const stage = createStageView({ settings: new Map([['setListPad', '["a",144,36]']]), go: () => went++,
    awake: { on() {}, off() {} }, nav: { requestMIDIAccess: async () => midi } })
  assert.equal(stage.takes('a', [144, 36, 90]), false)
  await stage.show(true)
  send(144, 36, 90)
  send(144, 37, 90)
  assert.equal(went, 1)
  assert.ok(stage.takes('a', [144, 36, 90]) && stage.takes('a', [128, 36, 0]))
  assert.equal(stage.takes('a', [144, 37, 90]), false)
  await stage.show(false)
  send(144, 36, 90)
  assert.equal(went, 1)
})
