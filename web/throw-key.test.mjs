// node --test web/throw-key.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createThrowKey } from './throw-key.js'

/** A page whose command Throw has the key `code`, with Ctrl if `ctrl`. */
function page(code, ctrl = false) {
  const target = new EventTarget()
  const down = new Set()
  let on = false
  // As the interface does it: it hears each key first, and acts once.
  target.addEventListener('keydown', (event) => {
    down.add(event.code)
    if (!event.repeat && event.code === code && down.has('ControlLeft') === ctrl) on = true
  }, { capture: true })
  target.addEventListener('keyup', (event) => down.delete(event.code), { capture: true })
  createThrowKey({ target, held: () => on, lift: () => { on = false } })
  const send = (type, fields) => target.dispatchEvent(Object.assign(new Event(type), fields))
  return {
    press: (key) => { send('keydown', { code: key, repeat: false }); return on },
    repeat: (key) => { send('keydown', { code: key, repeat: true }); return on },
    release: (key) => { send('keyup', { code: key }); return on },
    blur: () => { send('blur'); return on },
  }
}

test('another key that comes and goes does not end Throw', () => {
  const { press, repeat, release } = page('KeyX')
  assert.equal(press('KeyX'), true)
  assert.equal(press('ShiftLeft'), true)
  assert.equal(release('ShiftLeft'), true)
  assert.equal(repeat('KeyX'), true)
  assert.equal(release('KeyX'), false)
})

test('Throw ends with its own key while another is still down', () => {
  const { press, release } = page('KeyX')
  press('KeyX')
  press('ShiftLeft')
  assert.equal(release('KeyX'), false)
  assert.equal(release('ShiftLeft'), false)
})

test('Ctrl and J ends with J, not with Ctrl', () => {
  const { press, release } = page('KeyJ', true)
  assert.equal(press('ControlLeft'), false)
  assert.equal(press('KeyJ'), true)
  assert.equal(release('KeyJ'), false)
  press('KeyJ')
  assert.equal(release('ControlLeft'), true)
  assert.equal(release('KeyJ'), false)
})

test('a page that loses the keyboard lets go, and the next press counts again', () => {
  const { press, release, blur } = page('KeyX')
  press('KeyX')
  assert.equal(blur(), false)
  assert.equal(press('KeyX'), true)
  assert.equal(release('KeyX'), false)
})
