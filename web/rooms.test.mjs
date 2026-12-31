import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ELSEWHERE, createRooms } from './rooms.js'

const SPEAKERS = { id: 's', name: 'Studio speakers', twins: false }
const PHONES = { id: 'h', name: 'Headphones', twins: false }
const FOUND = { left: [[63, -9, 4]], right: [[80, -4, 2]], curves: [[1], [2]] }
const BANDS = [FOUND.left, FOUND.right]

// A browser with these settings. `again()` is the next visit.
function rig(values = {}) {
  const r = { said: [], heard: [], values }
  r.rooms = createRooms({
    settings: { get: (name) => r.values[name], set: (name, value) => (r.values[name] = JSON.parse(JSON.stringify(value))) },
    onChange: (state, bands) => r.heard.push([state, bands]),
    say: (text) => r.said.push(text),
  })
  r.last = () => r.heard.at(-1)
  r.again = () => rig(r.values)
  return r
}
function measured() {
  const r = rig()
  r.rooms.follow(SPEAKERS)
  r.rooms.change(r.rooms.measured(FOUND), { on: true })
  return r
}

test('it is on with the output it was measured with, off with another and says so once', () => {
  const r = measured().again()
  // Not before it is known where the sound goes.
  assert.equal(r.rooms.state(), 0)
  r.rooms.follow(SPEAKERS)
  assert.deepEqual(r.last(), [2, BANDS])
  for (const output of [PHONES, PHONES, { id: 'x', name: 'TV' }]) r.rooms.follow(output)
  assert.deepEqual(r.last(), [ELSEWHERE, null])
  assert.equal(r.said.length, 1)
  assert.match(r.said[0], /not evened out/)
  // Messages can end in a report of a fault.
  assert.ok(!/Headphones|Studio|TV/.test(r.said[0]))
  // Nothing is lost while there is no output.
  r.rooms.follow(undefined)
  r.rooms.follow(SPEAKERS)
  assert.deepEqual(r.last(), [2, BANDS])
  assert.deepEqual(r.said.slice(1), [''])
  r.rooms.follow(PHONES)
  assert.equal(r.said.length, 3)
  assert.equal(r.values.rooms.length, 1)
})

test('one that is switched off stays off, and nobody is told', () => {
  const r = measured()
  r.rooms.change(r.rooms.here(), { on: false })
  r.rooms.follow(PHONES)
  r.rooms.follow(SPEAKERS)
  assert.deepEqual(r.last(), [1, null])
  assert.deepEqual(r.said, [])
})

test('an output with a new id is found by its name, unless two have that name', () => {
  const r = measured().again()
  r.rooms.follow({ ...SPEAKERS, id: 'new', twins: true })
  assert.equal(r.rooms.state(), ELSEWHERE)
  r.rooms.follow({ ...SPEAKERS, id: 'new' })
  assert.equal(r.rooms.state(), 2)
  assert.equal(r.values.rooms[0].output.id, 'new')
  // From now on the id is enough.
  r.rooms.follow({ ...SPEAKERS, id: 'new', twins: true })
  assert.equal(r.rooms.state(), 2)
})

test('an unknown output has none until the person says that these are the speakers', () => {
  const r = measured()
  r.rooms.follow({ id: 'q', name: 'Line out' })
  assert.equal(r.rooms.here(), undefined)
  r.rooms.use(r.rooms.list()[0])
  assert.deepEqual(r.last(), [2, BANDS])
  const next = r.again()
  next.rooms.follow({ id: 'q', name: 'Line out' })
  assert.equal(next.rooms.state(), 2)
})

test('where the browser does not name the outputs, one answer is enough', () => {
  const r = measured()
  r.rooms.follow(null)
  assert.equal(r.rooms.state(), ELSEWHERE)
  r.rooms.use(r.rooms.list()[0])
  assert.equal(r.rooms.state(), 2)
  r.rooms.follow(SPEAKERS)
  assert.equal(r.rooms.state(), 2)
  r.rooms.follow(PHONES)
  assert.equal(r.rooms.state(), ELSEWHERE)
})

test('a correction from before outputs were known is kept', () => {
  const old = { on: true, ...FOUND }
  const hidden = rig({ room: old })
  hidden.rooms.follow(null)
  assert.deepEqual(hidden.last(), [2, BANDS])
  const r = rig({ room: old })
  r.rooms.follow(PHONES)
  assert.deepEqual(r.last(), [ELSEWHERE, null])
  assert.match(r.said[0], /say whether you hear the speakers/)
  r.rooms.follow(SPEAKERS)
  r.rooms.use(r.rooms.list()[0])
  assert.deepEqual(r.last(), [2, BANDS])
  assert.deepEqual(r.values.rooms[0].curves, FOUND.curves)
  assert.deepEqual(r.values.room, old)
  // Removed is removed.
  r.rooms.remove(r.rooms.here())
  assert.deepEqual(r.again().rooms.list(), [])
})

test('several rooms have names, and of two with one output the last used counts', () => {
  const r = measured()
  const first = r.rooms.here()
  const second = r.rooms.measured({ ...FOUND, left: [] })
  assert.deepEqual(r.rooms.list().map((room) => room.name), ['My room 2', 'My room'])
  assert.equal(r.rooms.here(), second)
  r.rooms.change(second, { name: '  Rehearsal  ' })
  r.rooms.use(first)
  const next = r.again()
  next.rooms.follow(SPEAKERS)
  assert.deepEqual([next.rooms.here().name, next.rooms.list()[1].name], ['My room', 'Rehearsal'])
  // Measuring again keeps the name and whether it is on.
  next.rooms.measured({ ...FOUND, right: [] }, next.rooms.here())
  assert.deepEqual(next.last(), [2, [FOUND.left, []]])
  assert.equal(next.rooms.list().length, 2)
})

test('damaged settings do not stop anything', () => {
  for (const rooms of [5, [null, 7, { left: 1 }], [{ left: [], right: [], output: 4, name: {} }]]) {
    const r = rig({ rooms })
    r.rooms.follow(SPEAKERS)
    assert.ok(r.rooms.list().length <= 1)
  }
})
