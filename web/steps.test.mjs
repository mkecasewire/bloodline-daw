// What the drum steps show of a time signature.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSteps, groupsOf, reshape, signAt, stepGroups } from './steps.js'

// A signature as a plan has it, with a bit for each accent.
const word = (count, value, accents) => count + 256 * value + 8192 * accents

test('a bar shows the groups of its signature, and quarters as before', () => {
  assert.deepEqual(groupsOf(word(7, 8, 0b0101001)), [3, 2, 2])
  assert.equal(stepGroups(word(7, 8, 0b0101001), 14).join(''), '00000011112222')
  assert.equal(stepGroups(word(6, 8, 0b001001), 24).join(''), '000000000000111111111111')
  assert.deepEqual(groupsOf(4), [])
  assert.equal(stepGroups(4, 16).join(''), '0000111122223333')
  assert.equal(stepGroups(4, 32).join(''), '00001111222233334444555566667777')
})

test('the panel takes the signature at the start marker', () => {
  const seven = word(7, 8, 0b0010101)
  const header = new Float64Array(20)
  header.set([2, 120, 4])
  assert.equal(signAt(header, 100), 4)
  // One change of the tempo and two of the signature.
  const changes = [1, 2, 4, 90, 0, 8, seven, 15, 3]
  header[14] = 1 + changes.length
  const plan = Float64Array.of(...header, ...changes)
  assert.deepEqual([0, 7.9, 8, 14, 15, 99].map((beat) => signAt(plan, beat)), [4, 4, seven, seven, 3, 3])
})

test('hits keep their places when a bar gets another length', () => {
  const grid = new Float64Array(2 * 16).map((_, i) => (i === 3 || i === 15 || i === 16 + 4 ? 1 : 0))
  const at = (made) => [...made.keys()].filter((i) => made[i])
  assert.deepEqual(at(reshape(grid, 1, { steps: 16, bars: 2 }, { steps: 14, bars: 2 }, 1)), [3, 14 + 4])
  assert.deepEqual(at(reshape(grid, 1, { steps: 16, bars: 2 }, { steps: 32, bars: 1 }, 2)), [6, 30])
})

/** A stand-in for any part of the page or of the audio: every call gives another one, and what is written stays. */
function anything(own = {}) {
  return new Proxy(Object.assign(function () {}, own), {
    get: (it, name) => (name in it ? it[name] : name === Symbol.iterator ? () => [][Symbol.iterator]() : name === Symbol.toPrimitive ? () => 0 : (it[name] = anything())),
    apply: () => anything(),
    construct: () => anything(),
  })
}

test('a style that comes back after the time signature changed does not get in with bars of the old length', (t) => {
  const parts = new Map()
  const part = (name) => parts.get(name) ?? parts.set(name, anything()).get(name)
  let worker
  const asked = []
  const page = {
    document: anything({ createElement: () => anything({ querySelector: part, querySelectorAll: () => [] }) }),
    Option: anything(),
    requestAnimationFrame() {},
    Worker: class { constructor() { worker = this } postMessage(data) { asked.push(data) } },
  }
  const before = Object.keys(page).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  Object.assign(globalThis, page)
  t.after(() => before.forEach(([name, was]) => (was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name])))
  const plan = new Float64Array(20)
  plan.set([2, 120, word(4, 4, 0)])
  const steps = createSteps({ audio: { context: () => anything({ sampleRate: 48000, currentTime: 0 }), playhead: () => ({ playing: false, position: 0 }) }, readPlan: () => plan, add() {} })
  steps.open(0)
  // Nothing is under way any more.
  worker.onmessage({ data: {} })
  worker.onmessage({ data: {} })
  asked.length = 0
  part('[data-style]').value = 3
  part('[data-fill]').onclick()
  const [wanted] = asked
  assert.deepEqual([wanted.style, wanted.steps, wanted.grid.length], [3, 16, 8 * 16])
  plan[2] = word(7, 8, 0)
  steps.changed()
  worker.onmessage({ data: { samples: new Float32Array(1), grid: wanted.grid, steps: wanted.steps } })
  const last = asked.at(-1)
  assert.deepEqual([last.steps, last.grid.length, last.style], [14, 8 * 14, 0])
  // It says so, also after the answers that were on their way, until something changes.
  for (const data of [{ styles: [['1', '7/8', 'Seven']] }, {}, {}]) worker.onmessage({ data })
  assert.match(part('[data-status]').textContent, /time signature changed, so the style was not filled in/)
  part('[data-clear]').onclick()
  worker.onmessage({ data: {} })
  assert.equal(part('[data-status]').textContent, '')
})
