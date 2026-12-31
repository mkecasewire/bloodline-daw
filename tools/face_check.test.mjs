import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bothScales, probe } from './face_check.mjs'

test('a fault says at which scales it was seen', () => {
  assert.deepEqual(bothScales(['Cut off: "A"', 'Cut off: "B"'], ['Cut off: "B"', 'Cut off: "C"']),
    ['Cut off: "A" (1x)', 'Cut off: "B" (1x and 2x)', 'Cut off: "C" (2x)'])
})

test('the window is timed by the clock of the page that opened it, and its first picture stays the first', () => {
  const song = { now: 1000 }
  class Ink {
    canvas = { id: 'labels', width: 10, height: 10 }
    rect() {}
    clearRect() {}
    getTransform() { return { isIdentity: true } }
  }
  const page = {
    requestAnimationFrame: () => 0, createImageBitmap: async () => {}, performance: { now: () => 3 }, parent: { performance: { now: () => song.now } },
    CanvasRenderingContext2D: Ink, WebAssembly: { instantiate: async () => {} },
  }
  page.window = page
  new Function(...Object.keys(page), `(${probe})()`)(...Object.values(page))
  assert.equal(page.faceProbe.first, null)
  const ink = new Ink()
  ink.clearRect()
  song.now = 1040
  ink.clearRect()
  assert.deepEqual([page.faceProbe.first, page.faceProbe.last], [1000, 1040])
})
