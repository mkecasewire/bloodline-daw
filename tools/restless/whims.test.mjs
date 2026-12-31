import assert from 'node:assert/strict'
import test from 'node:test'
import { Whims } from './whims.mjs'

test('the robot asks for each device by its real command', () => {
  const all = new Whims({ pick: (list) => list }).device().name
  assert.ok(all.includes('Use instrument: Synth'))
  assert.ok(all.includes('Add effect: Equaliser'))
  assert.ok(all.includes('Add effect on notes: Arpeggiator'))
  assert.ok(all.includes('Use drum kit: House'))
  assert.ok(!all.includes('Add effect: Synth'))
})

test('a menu choice ends with Enter instead of leaving the list open', () => {
  const robot = new Whims({ below: () => 0, pick: (list) => list[1] })
  const steps = robot.next({ controls: [{ name: 'Style', select: true }] })
  assert.deepEqual(steps, [{ do: 'click', on: 'Style' }, { do: 'key', key: 'ArrowDown' }, { do: 'key', key: 'Enter' }])
})

test('the middle of a note clip stays under the pointer at changing tempos', () => {
  const robot = new Whims({ chance: () => true, below: () => 0, pick: (list) => list[1] ?? list[0] })
  const project = { bpm: [{ beat: 0, bpm: 120 }, { beat: 3, bpm: 80 }], tracks: [{ id: 1 }],
    clips: [{ track: 1, start: 1, dur: 4, tempo: 60 }] }
  const spot = robot.spot({ song: { project }, view: [48, 0, 0], size: { w: 1280, h: 720 }, lanes: { x: 208, y: 98, row: 66 } })
  assert.deepEqual(spot, { x: 352, y: 105 })
})

test('half of the runs begin with a song that is there already', () => {
  const opening = (which) => new Whims({ chance: () => true, pick: (list) => list[which < 0 ? list.length - 1 : 0] }).opening()
  assert.match(opening(0)[0].file, /^tools\/old_songs\/\d+\.bloodline$/)
  assert.equal(opening(-1)[0].file, 'Harbour Project')
})
