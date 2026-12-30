import assert from 'node:assert/strict'
import test from 'node:test'
import { Random } from './fuzz/damage.mjs'
import { describe, Fault } from './restless/hands.mjs'
import { shorten } from './restless/shorten.mjs'
import { Whims } from './restless/whims.mjs'

test('a failure keeps only the steps it needs, in their order', async () => {
  const steps = Array.from({ length: 200 }, (_, i) => i)
  let tries = 0
  const short = await shorten(steps, async (list) => (tries++, list.includes(17) && list.indexOf(150) > list.indexOf(17)))
  assert.deepEqual(short, [17, 150])
  assert(tries < 80, `${tries} tries`)
})

test('without time left the steps stay as they are', async () => {
  assert.deepEqual(await shorten([1, 2, 3], async () => true, 0), [1, 2, 3])
})

test('the same fault with other numbers and names is one kind, another place in the song is not', () => {
  const kind = (text) => new Fault(text).kind
  assert.equal(kind('Undoing gives another song at project.tracks.2.gain: 1 became 0.5'), kind('Undoing gives another song at project.tracks.4.gain: 0 became 2'))
  assert.notEqual(kind('Undoing gives another song at project.tracks.2.gain: 1 became 0.5'), kind('Undoing gives another song at project.bpm: 1 became 0.5'))
})

test('a seed always makes the same choices, and each can be told to a person', () => {
  const state = {
    controls: [{ name: 'Snap', x: 900, y: 10, w: 40, h: 20 }, { name: '', x: 208, y: 98, w: 900, h: 300 }],
    view: [48, 0, 0], song: { project: { tracks: [], clips: [] }, notes: [] }, size: { w: 1440, h: 900 }, lanes: { x: 208, y: 98, row: 66 },
  }
  const choose = (seed) => {
    const whims = new Whims(new Random(seed))
    return [...whims.opening(), ...Array.from({ length: 300 }, () => whims.next(state)).flat()]
  }
  assert.deepEqual(choose(3), choose(3))
  assert.notDeepEqual(choose(3), choose(4))
  for (const step of choose(3)) assert.match(describe(step), /^[A-Z][^{}]*$/, JSON.stringify(step))
})
