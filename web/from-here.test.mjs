import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromHere, pressPlace } from './blood-ui/from-here.js'

test('Tab goes on from the place that was pressed', () => {
  const rects = [[0, 0, 50, 20], [100, 0, 50, 20], [100, 200, 50, 20]]
  // Right of the second: Tab leaves it for the third, and Shift+Tab comes to it.
  assert.deepEqual(fromHere(rects, 170, 10, false), { at: 1, lands: false })
  assert.deepEqual(fromHere(rects, 170, 10, true), { at: 1, lands: true })
  // Above the third, which is the next one.
  assert.deepEqual(fromHere(rects, 120, 190, false), { at: 2, lands: true })
  assert.deepEqual(fromHere(rects, 120, 190, true), { at: 2, lands: false })
  assert.equal(fromHere([], 1, 1, false), null)
})

test('a press counts for one Tab, and not once a control has the keyboard', () => {
  const pressed = pressPlace()
  pressed.press({ clientX: 7, clientY: 9 })
  assert.deepEqual(pressed.take(), [7, 9])
  // Tab came back into the page: it starts at the first control.
  assert.equal(pressed.take(), null)
  pressed.press({ clientX: 7, clientY: 9 })
  pressed.forget()
  assert.equal(pressed.take(), null)
})
