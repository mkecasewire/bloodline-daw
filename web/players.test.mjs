// Two stand-in devices on two tracks, through `createLivePlay` and the recorder as the page uses them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLastPlayed } from './last-played.js'
import { createLivePlay } from './live-play.js'
import { createLiveTakes } from './live-take.js'
import { createPlayers, createSharedKeys } from './players.js'

const SELECTED = 0xffffffff
globalThis.window ??= new EventTarget()
globalThis.document ??= Object.assign(new EventTarget(), { hidden: false, activeElement: null })

async function rig(t, { settings = new Map(), named = ['Keys', 'Pads'] } = {}) {
  const x = { played: [], sent: [], lines: '', selected: 1, song: 7, tracks: {}, records: [], settings, time: 0 }
  const store = { get: (key) => settings.get(key), set: (key, value) => (value === undefined ? settings.delete(key) : settings.set(key, structuredClone(value))) }
  const ports = named.map((name, i) => ({ id: `port ${i}`, name, type: 'input', state: 'connected' }))
  const access = { inputs: new Map(ports.map((port) => [port.id, port])) }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { requestMIDIAccess: async () => access } })
  // Node 20 has none of its own.
  t.after(() => (before ? Object.defineProperty(globalThis, 'navigator', before) : delete globalThis.navigator))
  // The audio clock is that of the page.
  const context = { state: 'running', get currentTime() { return x.time }, getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 1000 }) }
  const takes = createLiveTakes({
    tracks: () => x.records, rate: () => 48000, now: () => x.time, keep() {}, touch() {}, lift() {}, turn: (track, ...turn) => x.sent.push(`${track} wheels ${turn}`),
    send: (track, at, pitch, velocity, on) => x.sent.push(`${track} ${on ? '+' : '-'}${pitch} at ${at}`),
  })
  const last = createLastPlayed({ now: () => x.time, place: (second) => ({ beat: 2 * second, bpm: 120, loop: null }), changed() {} })
  const keys = createSharedKeys()
  const heard = (note) => {
    takes.note(note)
    last.note(note, takes.active(note.track))
  }
  const player = (by, more = {}) => createLivePlay({
    context, ...more,
    play: (track, pitch, velocity, on) => keys.turn(by, track, pitch, on) && x.played.push(`${track} ${on ? '+' : '-'}${pitch}`),
    wheels() {}, onNote() {}, onKeys() {}, onDevices() {}, report: assert.fail, ...more,
    onHeard: (note) => (note.type === 'on' || keys.ends(by, note.track, note.pitch)) && heard({ ...note, by }),
    onWheels(turned, track) { takes.wheels({ ...turned, track }); last.wheels({ ...turned, by }) },
  })
  // What app/players.blood does.
  const devices = () => x.lines.split('\n').filter(Boolean).map((line) => line.split('\t'))
  const players = createPlayers({
    settings: store, song: () => x.song, make: (track) => player(track), main: () => live, tell: (lines) => (x.lines = lines),
    tracks: () => devices().flatMap(([, track]) => [Number(track) || SELECTED, 0]),
    ties: () => devices().map(([, track, name]) => `${track}\t${name}`).join('\n'),
  })
  const live = player(undefined, {
    elsewhere: { hear: (id, event) => players.hear(id, event), gone: (id) => players.release(id) },
    onDevices: (_, list) => players.devices(list),
  })
  t.after(() => { live.close(); players.each((hand) => hand.close()) })
  live.setTrack(x.selected)
  await live.useMidi()
  x.tie = (i, track, name) => {
    x.lines = devices().map((one, at) => (at === i ? [one[0], track, name, one[3]] : one).join('\t')).join('\n')
    players.keep()
    players.aim()
  }
  x.key = (i, pitch, on, time) => {
    x.time = time
    ports[i].onmidimessage?.({ data: [on ? 0x90 : 0x80, pitch, on ? 100 : 0], timeStamp: time * 1000 })
  }
  x.plug = (i, on) => {
    ports[i].state = on ? 'connected' : 'disconnected'
    if (on) access.inputs.set(ports[i].id, ports[i])
    else access.inputs.delete(ports[i].id)
    access.onstatechange({ timeStamp: x.time * 1000 })
  }
  x.names = () => devices().map((one) => one[3])
  return Object.assign(x, { live, players, takes, last, ports })
}

test('two devices are recorded at once, each on its track', async (t) => {
  const x = await rig(t)
  x.tie(1, 2, 'Bass')
  x.records = [1, 2]
  await x.takes.begin(Promise.resolve({ frame: 48000, latency: 0 }))
  x.key(0, 60, true, 2)
  x.key(1, 60, true, 2.5)
  x.key(0, 60, false, 3)
  x.key(1, 60, false, 4)
  assert.deepEqual(x.sent.filter((line) => !line.includes('wheels')), ['1 +60 at 1', '2 +60 at 1.5', '1 -60 at 2', '2 -60 at 3'])
  assert.equal(x.last.offer(), null)
  // On a track that is not armed it is only remembered.
  x.takes.end()
  x.records = [1]
  await x.takes.begin(Promise.resolve({ frame: 0, latency: 0 }))
  x.key(1, 62, true, 5)
  x.key(1, 62, false, 6)
  assert.equal(x.last.offer().track, 2)
  x.takes.end()
  assert.equal(x.takes.active(), false)
})

test('what both played without recording is offered, counted from the same second', async (t) => {
  const x = await rig(t)
  x.tie(1, 2, 'Bass')
  // Somebody played long before.
  x.key(1, 30, true, 1)
  x.key(1, 30, false, 2)
  for (const [i, pitch, on, time] of [[0, 60, 1, 20], [1, 40, 1, 20.5], [0, 60, 0, 21], [0, 62, 1, 22], [1, 40, 0, 23], [0, 62, 0, 24]]) x.key(i, pitch, on, time)
  const keys = (events) => events.filter(([what]) => what === 1).map(([, at, pitch]) => [at, pitch])
  const { track, run, events, others } = x.last.offer()
  assert.deepEqual([track, run, keys(events)], [1, null, [[0, 60], [2, 62]]])
  assert.deepEqual(others.map((other) => [other.track, keys(other.events)]), [[2, [[0.5, 40]]]])
  x.last.forget()
  assert.deepEqual(keys(x.last.offer().events), [[0, 30]])
})

test('a device that is unplugged ends its note, and has its track again when it is back', async (t) => {
  const x = await rig(t)
  x.tie(1, 2, 'Bass')
  x.key(0, 60, true, 1)
  x.key(1, 40, true, 1)
  x.plug(1, false)
  assert.deepEqual(x.played, ['1 +60', '2 +40', '2 -40'])
  x.plug(1, true)
  x.key(1, 41, true, 2)
  assert.equal(x.played.at(-1), '2 +41')
  // Another track in the hand of somebody who plays ends the note, too.
  x.tie(1, 3, 'Drums')
  assert.equal(x.played.at(-1), '2 -41')
  x.key(1, 41, false, 3)
  x.key(1, 41, true, 3)
  assert.equal(x.played.at(-1), '3 +41')
})

test('two on one track do not end the notes of each other', async (t) => {
  const x = await rig(t)
  const both = async () => {
    x.played.length = 0
    x.key(0, 60, true, 1)
    x.key(1, 60, true, 2)
    x.key(0, 60, false, 3)
    assert.ok(!x.played.some((note) => note.includes('-')))
    x.key(1, 60, false, 4)
    return x.played.at(-1)
  }
  // The selected one, and both with it for themselves.
  x.tie(1, 1, 'Lead')
  assert.equal(await both(), '1 -60')
  assert.deepEqual(x.last.offer().events.map(([what]) => what), [1, 1, 0, 0])
  assert.deepEqual(x.last.offer().others, [])
  x.tie(0, 2, 'Bass')
  x.tie(1, 2, 'Bass')
  assert.equal(await both(), '2 -60')
})

test('tracks are remembered by the names of the devices, also of two with one name', async (t) => {
  const settings = new Map()
  const x = await rig(t, { settings, named: ['Box', 'Box'] })
  assert.deepEqual(x.names(), ['Box', 'Box (2)'])
  x.tie(1, 2, 'Bass')
  // The first goes away, and the other stays what it is.
  x.plug(0, false)
  assert.deepEqual([x.names(), x.lines.split('\t')[1]], [['Box (2)'], '2'])
  x.plug(0, true)
  assert.deepEqual(x.names().sort(), ['Box', 'Box (2)'])
  const again = await rig(t, { settings, named: ['Box', 'Box'] })
  assert.equal(again.lines, '0\t0\t\tBox\n0\t2\tBass\tBox (2)')
  // The number of a track says nothing in another song.
  again.song = 8
  again.players.aim()
  assert.equal(again.lines, '0\t0\t\tBox\n0\t0\tBass\tBox (2)')
  again.song = 7
  again.players.aim()
  again.tie(1, 0, '')
  assert.equal(settings.has('players'), false)
})

test('a game controller keeps its track when it becomes the first one', async (t) => {
  const x = await rig(t, { named: [] })
  const kind = 'Pad (STANDARD GAMEPAD Vendor: 045e Product: 028e)'
  x.players.pad(0, 0, kind)
  x.players.pad(1, 1, kind)
  assert.equal(x.lines, '1\t0\t\tPad\n2\t0\t\tPad (2)')
  x.tie(1, 2, 'Bass')
  x.players.play(1, [0x90, 40, 100], 1000)
  x.players.release('gamepad 2')
  assert.deepEqual(x.played, ['2 +40', '2 -40'])
  x.players.pad(0, null)
  x.players.pad(0, 1, kind)
  x.players.pad(1, null)
  assert.equal(x.lines, '1\t2\tBass\tPad (2)')
  x.players.play(0, [0x90, 41, 100], 1000)
  assert.equal(x.played.at(-1), '2 +41')
})
