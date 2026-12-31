import assert from 'node:assert/strict'
import test from 'node:test'
import { ACCESS, createMidiOut, valueAt } from './midi-out.js'

const SETTINGS = [1, -1, -1, 0, 0, ...Array(16).fill(0)]

function row(changes = {}) {
  return { track: 1, device: 10, name: 'Bass', port: 'Box', heard: true, settings: SETTINGS, notes: [], moves: [], cells: [], ...changes }
}

/**
 * A made-up engine and made-up outputs on a clock that the test turns. What an output gets is played in the order of its
 * times, as a device hears it.
 */
function studio(tracks, { loop = [0, 0], ports = ['Box'], bpm = 120, granted = true } = {}) {
  let time = 1000
  let timer = null
  let next = 0
  const song = { loop_start: loop[0], loop_end: loop[1], tracks }
  const engine = { playing: false, position: 0, launches: [], bpm, from: 0 }
  const made = ports.map((name, i) => ({ id: `${i}`, name, state: 'connected', got: [], send(data, at) {
    assert.ok(data.every((x) => Number.isInteger(x) && x >= 0 && x < 256), `${data}`)
    assert.ok(at === undefined || Number.isFinite(at))
    if (this.state === 'disconnected') throw new DOMException('gone', 'InvalidStateError')
    this.got.push({ data, at: Math.max(at ?? time, time), order: this.got.length })
  } }))
  const midi = Object.assign(new EventTarget(), { outputs: new Map(made.map((port) => [port.id, port])) })
  const heard = []
  const out = createMidiOut({
    read: () => (song.tracks.length ? JSON.stringify(song) : ''),
    context: () => ({ currentTime: time / 1000, getOutputTimestamp: () => ({ performanceTime: time, contextTime: time / 1000 }) }),
    tempo: () => ({ bpm: engine.bpm, from: engine.from }),
    onOutputs: (access, names) => heard.push([access, names]),
    missing: (text) => heard.push(text),
    requestMidi: async () => midi,
    permissions: { query: async () => ({ state: granted ? 'granted' : 'prompt' }) },
    now: () => time,
    setTimer: (f) => ((timer = f), 1),
    clearTimer: () => (timer = null),
  })
  const report = () => out.update({ position: engine.position, time: time / 1000, playing: engine.playing, launches: engine.launches })
  const looped = () => song.loop_end > song.loop_start
  return {
    song, engine, out, heard, midi, ports: made,
    get time() { return time },
    async open() { await out.changed(); return this },
    play(at) { Object.assign(engine, { playing: true, position: at }); report() },
    seek(at) { engine.position = at; report() },
    stop() { engine.playing = false; report() },
    report,
    /** Lets `ms` go by: a timer every 25 ms and a report every 32, neither quite in time. */
    run(ms, during = () => {}) {
      for (let i = 0; i < ms; i++) {
        time++
        if (engine.playing) {
          engine.position += 0.001
          if (looped() && engine.position >= song.loop_end - 1e-9 && engine.position < song.loop_end + 0.001) engine.position += song.loop_start - song.loop_end
        }
        during(i)
        if (time % 32 === 0 && engine.playing) report()
        if (++next % 25 === 0) timer?.()
      }
    },
    /** The notes of an output as `[on or off, pitch, ms]`, and whether any is left. */
    notes(i = 0, from = 0) {
      const all = [...made[i].got].sort((a, b) => a.at - b.at || a.order - b.order)
      return all.filter(({ data, at }) => [0x90, 0x80].includes(data[0] & 0xf0) && at >= from).map(({ data, at }) => [data[0] >= 0x90 ? 'on' : 'off', data[1], Math.round(at)])
    },
    hanging(i = 0) {
      const on = new Set()
      for (const [what, pitch] of this.notes(i)) what === 'on' ? on.add(pitch) : on.delete(pitch)
      return [...on]
    },
  }
}

/** Every start against the plan, to 2 ms. */
function assertOns(notes, wanted) {
  const ons = notes.filter(([what]) => what === 'on')
  assert.deepEqual(ons.map(([, pitch]) => pitch), wanted.map(([pitch]) => pitch), JSON.stringify(ons))
  for (let i = 0; i < ons.length; i++) assert.ok(Math.abs(ons[i][2] - wanted[i][1]) <= 2, `${ons[i]} instead of ${wanted[i]}`)
}

test('a curve is straight between its points and jumps where two share a time', () => {
  const xs = [1, 0, 2, 10, 2, 50, 3, 60]
  assert.deepEqual([0, 1.5, 2, 2.5, 9].map((x) => valueAt(xs, x)), [0, 5, 50, 55, 60])
  // One with a round never ends.
  assert.deepEqual([1, 2, 2.5, 4002.5].map((x) => valueAt([0, 9, 1, 0, 3, 10], x, [1, 2])), [0, 5, 7.5, 7.5])
  // Before its end it can have parts that repeat too: here each second from 1 to 5.
  const parts = [6, 1, 1, 1, 5]
  assert.deepEqual([0.5, 1.5, 4.5, 5, 5.5, 9.5].map((x) => valueAt([0, 0, 1, 0, 2, 10, 5, 50, 6, 60, 7, 70], x, parts)), [0, 5, 5, 50, 55, 65])
})

test('every note goes out ahead with its own time', async () => {
  const s = await studio([row({ notes: [0, 0.1, 60, 1, 0.25, 0.5, 62, 0.5, 0.5, 0.75, 62, 0.001] })]).open()
  s.play(0)
  s.run(1000, () => s.ports[0].got.forEach((x) => (x.seen ??= s.time)))
  const t = 1000
  assert.deepEqual(s.notes(), [['on', 60, t], ['off', 60, t + 100], ['on', 62, t + 250], ['off', 62, t + 500], ['on', 62, t + 500], ['off', 62, t + 750]])
  const ons = s.ports[0].got.filter(({ data }) => data[0] === 0x90)
  assert.deepEqual(ons.map(({ data }) => data[2]), [127, 64, 1])
  assert.ok(ons.slice(1).every((x) => x.at - x.seen > 30), 'early enough')
})

test('a loop ends its notes at the end and begins them again', async () => {
  const s = await studio([row({ notes: [0, 0.1, 60, 1, 0.9, 3, 64, 1] })], { loop: [0, 1] }).open()
  s.play(0)
  s.run(3500)
  assertOns(s.notes(), [[60, 1000], [64, 1900], [60, 2000], [64, 2900], [60, 3000], [64, 3900], [60, 4000]])
  assert.ok(s.notes().some(([what, pitch, at]) => what === 'off' && pitch === 64 && Math.abs(at - 2000) <= 2))
  s.stop()
  s.run(400)
  assert.deepEqual(s.hanging(), [])
})

test('a long note comes in late after a jump, a short one does not', async () => {
  const s = await studio([row({ notes: [0, 5, 60, 1, 1.9, 2.4, 61, 1] })]).open()
  s.play(2)
  s.run(100)
  assertOns(s.notes(), [[60, 1000]])
})

test('a seek ends what sounds and goes on at the new place', async () => {
  const s = await studio([row({ notes: [0, 1.5, 60, 1, 8.2, 8.4, 65, 1] })]).open()
  s.play(0)
  s.run(300)
  s.seek(8)
  s.run(600)
  assertOns(s.notes(), [[60, 1000], [65, 1500]])
  const off = s.notes().find(([what, pitch]) => what === 'off' && pitch === 60)
  assert.equal(off[2], 1300)
  assert.deepEqual(s.hanging(), [])
})

test('a stop leaves nothing hanging, even if the output forgets its queue', async () => {
  for (const ms of [1, 40, 160, 210, 240, 333]) {
    const s = await studio([row({ notes: Array.from({ length: 40 }, (_, i) => [i * 0.05, i * 0.05 + 0.2, 40 + i, 1]).flat() })]).open()
    s.play(0)
    s.run(ms)
    s.stop()
    assert.deepEqual(s.hanging(), [], `after ${ms} ms`)
    // The clock for the same device clears it.
    s.ports[0].got = s.ports[0].got.filter(({ at }) => at <= s.time)
    s.run(400)
    assert.deepEqual(s.hanging(), [], `after ${ms} ms and a clear`)
  }
})

test('mute, a removed track, a new channel and leaving the page end the notes', async () => {
  const changes = {
    mute: (s) => (s.song.tracks = [row({ notes: [0, 9, 60, 1], heard: false })]),
    remove: (s) => (s.song.tracks = []),
    channel: (s) => (s.song.tracks = [row({ notes: [], settings: [5, ...SETTINGS.slice(1)] })]),
    'deleted note': (s) => (s.song.tracks = [row({ notes: [] })]),
  }
  for (const [name, change] of Object.entries(changes)) {
    const s = await studio([row({ notes: [0, 9, 60, 1] })]).open()
    s.play(0)
    s.run(500)
    assert.deepEqual(s.hanging(), [60])
    change(s)
    s.out.changed()
    s.run(300)
    assert.deepEqual(s.hanging(), [], name)
    assert.equal(s.ports[0].got.findLast(({ data }) => (data[0] & 0xf0) === 0x80).data[0], 0x80, 'on the channel it began on')
  }
  const s = await studio([row({ notes: [0, 9, 60, 1] })]).open()
  s.play(0)
  s.run(500)
  s.out.close()
  assert.deepEqual(s.hanging(), [])
})

test('the delay of the device moves its notes earlier, but the first is not lost', async () => {
  const settings = SETTINGS.with(4, 40)
  const s = await studio([row({ settings, notes: [0, 0.1, 60, 1, 0.5, 0.6, 61, 1] })]).open()
  s.play(0)
  s.run(800)
  assertOns(s.notes(), [[60, 1000], [61, 1460]])
})

test('two devices get their own notes, also when they share an output', async () => {
  const s = await studio([
    row({ notes: [0.1, 0.2, 60, 1] }),
    row({ track: 2, device: 20, port: 'Drums', settings: SETTINGS.with(0, 10), notes: [0.2, 0.3, 36, 1] }),
    row({ track: 3, device: 30, settings: SETTINGS.with(0, 2), notes: [0.1, 0.4, 60, 1] }),
  ], { ports: ['Box', 'Drums'] }).open()
  s.play(0)
  s.run(600)
  assertOns(s.notes(1), [[36, 1200]])
  assert.equal(s.ports[1].got.find(({ data }) => data[1] === 36).data[0], 0x99)
  assert.deepEqual(s.ports[0].got.filter(({ data }) => data[0] < 0xa0).map(({ data, at }) => [data[0], Math.round(at)]).sort((a, b) => a[1] - b[1] || a[0] - b[0]), [[0x90, 1100], [0x91, 1100], [0x80, 1200], [0x81, 1400]])
})

test('a missing output is named, the rest plays, and it goes on once it is back', async () => {
  const s = await studio([row({ notes: [0, 9, 60, 1] }), row({ track: 2, device: 20, name: 'Drums', port: 'Beat', notes: [0.1, 0.2, 36, 1] })], { ports: ['Box', 'Beat'] }).open()
  s.play(0)
  s.run(300)
  s.ports[0].state = 'disconnected'
  s.midi.dispatchEvent(new Event('statechange'))
  assert.match(s.heard.findLast((x) => typeof x === 'string'), /^Box is not connected, so Bass cannot be heard/)
  s.run(300)
  assertOns(s.notes(1), [[36, 1100]])
  s.ports[0].state = 'connected'
  s.midi.dispatchEvent(new Event('statechange'))
  assert.equal(s.heard.findLast((x) => typeof x === 'string'), '')
  s.run(100)
  assert.equal(s.notes().filter(([what]) => what === 'on').length, 2)
})

for (const late of [false, true]) test(`a device that was unplugged hears the end of what it still plays once it is back${late ? ', also if sending failed first' : ''}`, async () => {
  const s = await studio([row({ notes: [0, 2, 40, 0.8] })]).open()
  const plugged = (state) => {
    s.ports[0].state = state
    if (late && state === 'disconnected') s.out.wheels(1, 0.5, 0, 0)
    s.midi.dispatchEvent(new Event('statechange'))
  }
  s.play(0)
  s.out.play(1, 50, 0.8, true)
  s.out.pedal(1, true)
  s.run(500)
  plugged('disconnected')
  s.out.play(1, 50, 0, false)
  s.stop()
  s.run(500)
  assert.deepEqual(s.hanging(), [40, 50])
  plugged('connected')
  s.run(200)
  assert.deepEqual(s.hanging(), [])
  assert.deepEqual(s.ports[0].got.filter(({ data }) => data[0] === 0xb0 && data[1] === 64).at(-1).data, [0xb0, 64, 0])
})

test('bank, program and controllers are sent when they change, and curves in steps', async () => {
  const settings = SETTINGS.with(1, 2).with(3, 5).with(5, 90).with(13, 74).with(14, 71)
  const s = await studio([row({ settings, notes: [0, 1, 60, 1], moves: [{ what: 3, points: [0, 0, 0.1, 127] }, { what: 0, points: [0, -1, 0.05, 1] }] })]).open()
  s.run(50)
  const data = () => s.ports[0].got.map(({ data }) => data)
  assert.deepEqual(data(), [[0xb0, 0, 2], [0xc0, 4], [0xb0, 74, 90], [0xb0, 71, 0]])
  s.play(0)
  s.run(500)
  const filter = s.ports[0].got.filter(({ data }) => data[1] === 71 && data[0] === 0xb0)
  assert.equal(filter.at(-1).data[2], 127)
  assert.ok(filter.length >= 10 && filter.length <= 12, `${filter.length}`)
  for (const { data, at } of filter.slice(1)) assert.ok(Math.abs(data[2] - Math.min(127, (at - 1050) * 1.27)) < 2, `${data} at ${at}`)
  const bends = s.ports[0].got.filter(({ data }) => data[0] === 0xe0)
  assert.deepEqual([bends[0].data, bends.at(-1).data], [[0xe0, 0, 0], [0xe0, 127, 127]])
  // Undo of a setting at rest.
  s.stop()
  s.song.tracks = [row({ settings: settings.with(5, 10) })]
  s.out.changed()
  s.run(50)
  assert.deepEqual(data().findLast(([status, number]) => status === 0xb0 && number === 74), [0xb0, 74, 10])
})

const programs = (s) => s.ports[0].got.toSorted((a, b) => a.at - b.at || a.order - b.order)
  .filter(({ data }) => data[0] === 0xc0 || (data[0] === 0xb0 && [0, 32].includes(data[1])))
  .map(({ data, at }) => [...data.slice(data[0] === 0xc0 ? 0 : 1), Math.round(at)])

test('a song that opens and Play both send bank, then program, then the first note', async () => {
  const s = await studio([row({ settings: SETTINGS.with(1, 2).with(2, 32).with(3, 5), notes: [0, 1, 60, 1] })]).open()
  s.run(50)
  const all = () => s.ports[0].got.map(({ data }) => data)
  const sound = [[0xb0, 0, 2], [0xb0, 32, 32], [0xc0, 4]]
  assert.deepEqual(all(), sound)
  s.play(0)
  s.run(200)
  assert.deepEqual(all().slice(3), [...sound, [0x90, 60, 127]])
  const [bank, , program, note] = s.ports[0].got.slice(3)
  assert.ok(bank.at <= program.at && program.at <= note.at)
})

test('a program changes within the song just before the note that needs it, and a jump back wins', async () => {
  const moves = [{ what: 13, points: [0, 1, 1, 1, 1, 9] }, { what: 11, points: [0, -1, 1, -1, 1, 3] }]
  const s = await studio([row({ notes: [1, 1.5, 60, 1], moves })]).open()
  s.play(0)
  s.run(1200)
  const at = s.notes()[0][2]
  const [first, bank, program, ...rest] = programs(s)
  assert.deepEqual([first.slice(0, 2), bank.slice(0, 2), program.slice(0, 2), rest], [[0xc0, 0], [0, 3], [0xc0, 8], []])
  assert.ok(program[2] < at && program[2] >= at - 25, `${program[2]} for a note at ${at}`)
  // The change is in the queue of the output when the song jumps back.
  const t = await studio([row({ notes: [1, 1.5, 60, 1], moves })]).open()
  t.play(0)
  t.run(940)
  t.seek(0.2)
  t.run(300)
  assert.equal(programs(t).at(-1)[1], 0)
})

test('the same song opened again, and Send now, send the program and all values once more', async () => {
  const s = await studio([row({ settings: SETTINGS.with(3, 5).with(5, 90).with(13, 74) })], { ports: ['Box', 'Other'] }).open()
  s.run(50)
  const all = [[0xc0, 4], [0xb0, 74, 90]]
  const got = () => s.ports[0].got.splice(0).map(({ data }) => data)
  assert.deepEqual(got(), all)
  s.out.changed()
  s.run(50)
  assert.deepEqual(got(), [])
  s.out.close()
  s.run(50)
  assert.deepEqual(got(), [], 'nothing of the song that goes')
  s.out.changed()
  s.run(50)
  assert.deepEqual(got(), all)
  s.out.sendAgain(1)
  s.out.sendAgain(7)
  s.run(50)
  assert.deepEqual(got(), all)
  assert.deepEqual(s.ports[1].got, [])
  s.song.tracks = [row({ port: '', settings: SETTINGS.with(3, 5) })]
  s.out.changed()
  s.out.sendAgain(1)
  s.run(50)
  assert.deepEqual([...got(), ...s.ports[1].got], [], 'no device is chosen')
})

test('a change of tempo and an edit keep the notes in place', async () => {
  const s = await studio([row({ notes: [0, 0.1, 60, 1, 1, 1.1, 61, 1] })]).open()
  s.play(0)
  s.run(500)
  // The same beats at a faster tempo; the engine keeps its beat and so jumps in seconds.
  s.song.tracks = [row({ notes: [0, 0.05, 60, 1, 0.5, 0.55, 61, 1, 0.75, 0.8, 62, 1] })]
  s.engine.bpm = 240
  s.out.changed()
  s.seek(0.25)
  s.run(700)
  assertOns(s.notes(), [[60, 1000], [61, 1750], [62, 2000]])
  assert.deepEqual(s.hanging(), [])
})

test('cells of the launcher play in place of the song from the beat of their launch', async () => {
  // At 120 a beat lasts 500 ms.
  const cells = [{ cell: 7, beats: 1, once: false, notes: [0, 0.5, 70, 1], moves: [] }, { cell: 8, beats: 1, once: true, notes: [0, 3, 80, 1], moves: [] }]
  const s = await studio([row({ cells, notes: Array.from({ length: 40 }, (_, i) => [i / 4, i / 4 + 0.1, 60, 1]).flat() })]).open()
  s.play(0)
  s.run(600)
  s.engine.launches = [1, 0, 0, 1, 7, 2]
  s.run(400)
  s.run(1100, () => (s.engine.launches = [1, 7, ((s.time - 2000) / 500) % 1, 0, 0, 0]))
  s.engine.launches = [1, 7, ((s.time - 2000) / 500) % 1, 2, 8, 6]
  s.run(900, () => { if (s.time < 4000) s.engine.launches[2] = ((s.time - 2000) / 500) % 1 })
  s.run(900, () => (s.engine.launches = [1, 8, Math.min(1, (s.time - 4000) / 500), 0, 0, 0]))
  assertOns(s.notes(), [[60, 1000], [60, 1250], [60, 1500], [60, 1750], [70, 2000], [70, 2500], [70, 3000], [70, 3500], [80, 4000]])
  s.stop()
  assert.deepEqual(s.hanging(), [])
})

test('keys played by hand go out at once and written notes do not cut them', async () => {
  const s = await studio([row({ notes: [0.1, 0.3, 60, 1] })]).open()
  assert.equal(s.out.play(9, 60, 1, true), false)
  assert.equal(s.out.wheels(9, 0, 0, 0), false)
  s.play(0)
  s.run(200)
  assert.equal(s.out.play(1, 60, 0.5, true), true)
  s.run(400)
  s.stop()
  s.run(300)
  assert.deepEqual(s.hanging(), [60])
  s.out.play(1, 60, 0, false)
  assert.deepEqual(s.hanging(), [])
  assert.equal(s.out.wheels(1, -1, 1, 0.5), true)
  assert.deepEqual(s.ports[0].got.slice(-3).map(({ data }) => data), [[0xe0, 0, 0], [0xb0, 1, 127], [0xd0, 64]])
})

test('the pressure in the song goes out as that of the whole keyboard', async () => {
  const s = await studio([row({ notes: [0, 1, 60, 1], moves: [{ what: 10, points: [0, 0.5] }] })]).open()
  s.play(0)
  s.run(300)
  assert.deepEqual(s.ports[0].got.map(({ data }) => data).filter(([status]) => status >= 0xb0), [[0xd0, 64]])
})

test('the end of all notes reaches every key', async () => {
  const s = await studio([row()]).open()
  s.out.endNotes()
  assert.equal(new Set(s.ports[0].got.filter(({ data }) => data[0] === 0x80).map(({ data }) => data[1])).size, 128)
})

test('the end of all notes lifts a pedal that was let go while its cable was out', async () => {
  const s = await studio([row()]).open()
  s.out.pedal(1, true)
  s.ports[0].state = 'disconnected'
  s.out.pedal(1, false)
  s.ports[0].state = 'connected'
  s.midi.dispatchEvent(new Event('statechange'))
  s.out.endNotes()
  assert.equal(s.ports[0].got.findLast(({ data }) => data[0] === 0xb0 && data[1] === 64).data[2], 0)
})

test('another output ends the notes that two players hold on the one before', async () => {
  const s = await studio([row(), row({ track: 2, device: 20 })], { ports: ['Box', 'Other'] }).open()
  s.out.play(1, 48, 1, true)
  s.out.play(2, 50, 1, true)
  s.song.tracks[1].port = 'Other'
  s.out.changed()
  s.run(30)
  assert.deepEqual(s.hanging(), [48])
})

test('nothing is asked before the user wants it, and a refusal is told', async () => {
  const s = await studio([row({ notes: [0, 1, 60, 1] })], { granted: false }).open()
  s.play(0)
  s.run(300)
  assert.deepEqual([s.ports[0].got, s.heard], [[], []])
  await s.out.find()
  assert.deepEqual(s.heard, [[ACCESS.allowed, ['Box']]])
  s.run(100)
  assert.equal(s.ports[0].got.length > 0, true)
  const heard = []
  const refused = createMidiOut({ read: () => '', context: () => null, tempo: () => ({ bpm: 120, from: 0 }), onOutputs: (...x) => heard.push(x), requestMidi: async () => { throw Error('no') } })
  await refused.find()
  assert.deepEqual(heard, [[ACCESS.refused, []]])
})

test('damaged values send nothing wrong and never hang', async () => {
  const s = await studio([row({ notes: [0, 1, 200, 1, 0, 0, 60.5, 1, 0.1, 0.1, 60, 1, 0.2, 0.1, 61, 9, 5], moves: [{ what: 2, points: [0, 1e9] }], settings: SETTINGS.with(13, 74), cells: [{ cell: 3, beats: 0, once: false, notes: [], moves: [] }] })], { loop: [0.5, 0.5001] }).open()
  s.play(0)
  s.run(400)
  s.stop()
  s.run(300)
  assertOns(s.notes(), [[60, 1100], [61, 1200]])
  assert.deepEqual(s.hanging(), [])
})

test('without a hardware synth the timing of the sound is never asked for, as Firefox can hang on it', () => {
  let asked = 0
  const context = { currentTime: 0, getOutputTimestamp: () => (asked++, {}), get outputLatency() { return asked++ } }
  const out = createMidiOut({ read: () => '', context: () => context, tempo: () => ({ bpm: 120, from: 0 }), permissions: undefined, requestMidi: undefined })
  out.update({ position: 1, time: 1, playing: true })
  assert.equal(asked, 0)
})

test('a hit of a repeating key goes out when it is heard', async () => {
  const s = await studio([row()]).open()
  assert.ok(s.out.play(1, 42, 1, true, (s.time + 30) / 1000))
  assert.ok(s.out.play(1, 42, 0, false, (s.time + 60) / 1000))
  assert.deepEqual(s.notes(), [['on', 42, s.time + 30], ['off', 42, s.time + 60]])
  assert.ok(!s.out.play(2, 42, 1, true, 2))
})

test('two tracks on one channel share a key and pedal until the last release', async () => {
  const s = await studio([row(), row({ track: 2, device: 11 })]).open()
  const sent = s.ports[0].got
  sent.length = 0
  s.out.pedal(1, true)
  s.out.play(1, 60, 1, true)
  s.out.pedal(2, true)
  s.out.play(2, 60, 1, true)
  s.out.play(1, 60, 0, false)
  s.out.pedal(1, false)
  assert.deepEqual(sent.map((e) => e.data), [[0xb0, 64, 127], [0x90, 60, 127]])
  s.out.releaseHands()
  assert.deepEqual(sent.slice(2).map((e) => e.data), [[0xb0, 64, 0], [0x80, 60, 0]])
  assert.deepEqual(s.hanging(), [])
})

test('a pedal lane goes out with the notes and lifts after Stop', async () => {
  const s = await studio([row({ settings: SETTINGS.with(13, 64), moves: [{ what: 2, points: [0, 0, 0.1, 0, 0.1, 127] }], notes: [0, 3, 60, 1] })]).open()
  s.play(0)
  s.run(220)
  s.stop()
  const changes = s.ports[0].got.filter(({ data }) => data[0] === 0xb0 && data[1] === 64)
  assert.deepEqual(changes.map(({ data }) => data[2]), [127, 0])
  assert.ok(Math.abs(changes[0].at - 1100) < 11)
  assert.equal(changes[1].at, s.time)
  assert.deepEqual(s.hanging(), [])
})

test('a muted track, a new song or a reconnected output cannot inherit a live key', async () => {
  for (const action of ['mute', 'song', 'reconnect']) {
    const s = await studio([row()]).open()
    s.out.play(1, 48, 1, true)
    s.out.pedal(1, true)
    if (action === 'song') s.out.close()
    if (action === 'mute') {
      s.song.tracks[0].heard = false
      s.out.changed()
      s.run(30)
    }
    if (action === 'reconnect') {
      s.midi.outputs.clear()
      s.midi.dispatchEvent(new Event('statechange'))
      s.midi.outputs.set('0', s.ports[0])
      s.midi.dispatchEvent(new Event('statechange'))
    }
    assert.deepEqual(s.hanging(), [], action)
    assert.equal(s.ports[0].got.findLast(({ data }) => data[1] === 64).data[2], 0)
  }
})

test('a scheduled clip end and an earlier hand release cannot defer to each other', async () => {
  const s = await studio([row({ notes: [0, 0.1, 60, 1] }), row({ track: 2, device: 11 })]).open()
  s.play(0)
  s.out.play(2, 60, 1, true)
  s.run(50)
  assert.deepEqual(s.notes(), [['on', 60, 1000]])
  s.out.play(2, 60, 0, false)
  s.run(100)
  assert.deepEqual(s.notes(), [['on', 60, 1000], ['off', 60, 1100]])
  assert.deepEqual(s.hanging(), [])
})

test('each round of a loop plays the notes that a take has added since, and one that is erased while it sounds ends', async () => {
  const track = row({ notes: [0, 0.1, 60, 1] })
  const s = await studio([track], { loop: [0, 1] }).open()
  s.play(0)
  s.run(500)
  track.notes = [0, 0.1, 60, 1, 0.3, 0.4, 62, 1]
  await s.out.changed()
  s.run(1000)
  track.notes = [0, 0.1, 60, 1, 0.3, 0.4, 62, 1, 0.8, 3, 64, 1]
  s.out.changed()
  s.run(1350)
  // It has gone on for a while in this round.
  track.notes = [0, 0.1, 60, 1, 0.3, 0.4, 62, 1]
  s.out.changed()
  s.run(1000)
  assertOns(s.notes(), [[60, 1000], [60, 2000], [62, 2300], [64, 2800], [60, 3000], [62, 3300], [64, 3800], [60, 4000], [62, 4300]])
  s.stop()
  s.run(400)
  assert.deepEqual(s.hanging(), [])
})

test('the notes that a recording of the synth plays end in time, and at once when it is stopped', async () => {
  const s = await studio([row({ notes: [0, 0.2, 60, 1, 0.5, 9, 64, 1] })]).open()
  const run = s.out.record(1, 0, s.time / 1000)
  run.step()
  s.run(700, () => run.step())
  assert.deepEqual(s.notes(), [['on', 60, 1000], ['off', 60, 1200], ['on', 64, 1500]])
  run.stop()
  assert.deepEqual(s.hanging(), [])
})

test('a playing style goes out before its note, also from the middle, and on a channel of its own', async () => {
  // Long from 0 s and short from 1 s on, both as keys, and a controller and a program with them.
  const notes = [0, 0.01, 24, 2, 0, 0.5, 60, 0.5, 0.995, 1.01, 26, 2, 1, 1.5, 60, 0.5, 2, 2.5, 62 + 3 * 1024, 0.5]
  const moves = [{ what: 160, points: [0, 1, 0.995, 1, 0.995, 127] }, { what: 256, points: [0, 5] }]
  const s = await studio([row({ notes, moves })]).open()
  s.play(0)
  s.run(2600)
  const got = s.ports[0].got.map(({ data, at }) => [...data, Math.round(at)])
  const first = got.filter(([what]) => (what & 0xf0) === 0x90)
  assert.deepEqual(first.map(([what, pitch, , at]) => [what & 15, pitch, at - 1000]), [[0, 24, 0], [0, 60, 0], [0, 26, 995], [0, 60, 1000], [2, 62, 2000]])
  const turned = got.filter(([what, number]) => what === 0xb0 && number === 32)
  assert.deepEqual(turned.map(([, , value]) => value), [1, 127])
  assert.ok(turned[1][3] > 1980 && turned[1][3] <= 1995)
  assert.equal(got.filter(([what, program]) => what === 0xc0 && program === 4).length, 1)
  assert.deepEqual(s.hanging(), [])
  // From 1.8 s on, the short style holds.
  s.stop()
  s.run(300)
  const from = s.time
  s.play(1.8)
  s.run(100)
  assert.deepEqual(s.notes(0, from).slice(0, 2).map(([what, pitch]) => [what, pitch]), [['on', 26], ['off', 26]])
})

test('a style program waits for its first point time, sends on seek, and distinguishes 127 from 128', async () => {
  const notes = [0, 0.5, 60, 0.5, 2, 0.5, 62, 0.5, 3, 0.5, 64, 0.5]
  const moves = [{ what: 256, points: [1.995, 127, 2.995, 127, 2.995, 128] }]
  const s = await studio([row({ notes, moves })]).open()
  s.play(0)
  s.run(500)
  assert.deepEqual(s.ports[0].got.filter(({ data }) => data[0] === 0xc0), [])
  s.run(2700)
  const programs = s.ports[0].got.filter(({ data }) => data[0] === 0xc0).map(({ data, at }) => [data[1], Math.round(at) - 1000])
  assert.deepEqual(programs.map(([p]) => p), [126, 127])
  assert.ok(programs[0][1] > 1970 && programs[0][1] <= 1995, `first: ${programs[0][1]}`)
  assert.ok(programs[1][1] > 2970 && programs[1][1] <= 3000, `second: ${programs[1][1]}`)
  s.stop()
  s.run(100)
  const from = s.ports[0].got.length
  s.play(2.1)
  s.run(100)
  assert.deepEqual(s.ports[0].got.slice(from).filter(({ data }) => data[0] === 0xc0).map(({ data }) => data[1]), [126])
})

