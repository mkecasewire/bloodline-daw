// The audio thread: runs engine.wasm and reports position and meters.
import { createEars } from './ears.js'
import { createEvener } from './room.js'
import { createGuard } from './guard.js'
import { Engine } from './engine.js'
import { createHeldNotes } from './held-notes.js'
import { HeardInputs } from './heard-inputs.js'
import { createLayerChains } from './layer-chains.js'
import { createLayerKeys } from './layers.js'
import { createLoad } from './load.js'
import { liveSides } from './live-sides.js'
import { BusStream, PlayedStream } from './played-stream.js'
import { createLoopLayers } from './loop-layers.js'
import { ReferenceMonitor } from './reference-monitor.js'
import { warmCalls, warmUp } from './warm.js'
import { alloc, lend, pull } from './wasm.js'

const REPORTS_PER_SECOND = 30
// A stop fades for this long, in seconds.
const FADE_S = 0.005
// Of `bl_launch`: ask again before the next block.
const LATER = 2
// The highest level of `bl_shed`.
const SHED_MAX = 8

class Player extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.failed = false
    // Number of the last transport command, echoed so the page can ignore reports from before it.
    this.seq = 0
    this.count = null
    // The frame of the context where a counted song begins, and the second of the song where it stops again, if any.
    this.starts = 0
    this.until = null
    // Launches that wait for the next block, in order.
    this.launches = []
    this.elapsed = 0
    // The frame of the context that the engine renders next.
    this.next = 0
    // The tempo of a row in the launcher, as last reported.
    this.pace = 0
    // Whether the last report had a looper.
    this.looped = false
    this.quiet = true
    // Messages about samples that still have to be carried out, in order.
    this.incoming = []
    // Samples that the page let go of while they still sounded, and the frames until they are tried again.
    this.leaving = new Set()
    this.leaveIn = 0
    this.measuring = false
    // The effect the page looks at, or 0.
    this.watching = 0
    // How many sources the Meters panel looks at, and how the person listens.
    this.views = 0
    this.ears = createEars(sampleRate)
    this.room = createEvener(sampleRate)
    // For the first and for the second output.
    this.guards = [createGuard(sampleRate), createGuard(sampleRate)]
    this.load = createLoad(sampleRate)
    this.showLoad = false
    // How much gives way because the computer is too slow. It goes back to 0 only at rest, so it cannot flutter.
    this.level = 0
    // The instruments in the companion that are played by hand: track to `{ id, stream }`.
    this.played = new Map()
    // Device id to how late sound comes back to its place, and to the stream that brings it.
    this.reach = new Map()
    this.buses = new Map()
    this.listen = liveSides()
    // Where the hand has the wheels of each track.
    this.wheels = new Map()
    // The track whose keys go through effects on notes, or 0.
    this.turned = 0
    // The track whose keys repeat.
    this.repeating = 0
    this.repeats = false
    this.midi = 0
    // The track whose keys other tracks play too, or 0, and what they play.
    this.layered = 0
    this.layers = createLayerKeys()
    // How many outlets of the engine are on.
    this.outlets = 0
    // Whether the engine has a second output.
    this.second = false
    this.port.onmessage = ({ data }) => {
      if (this.failed) return
      try {
        this.receive(data)
      } catch (error) {
        this.fail(error)
      }
    }
    try {
      const module = new WebAssembly.Module(processorOptions.wasm)
      this.engine = new Engine(module, sampleRate)
      this.heard = new HeardInputs(this.engine)
      this.engine.x.bl_let_loops(this.engine.handle)
      this.layersOfLoops = createLoopLayers(this.engine)
      this.held = createHeldNotes({ rate: sampleRate, read: (place) => this.engine.held(place), tell: (message) => this.port.postMessage(message) })
      this.chains = createLayerChains(this.engine, (track, pitch, velocity, on, frame, made) => {
        // The page plays the synths outside the computer, but it does not know what effects make here.
        if (!this.sound(track, pitch, velocity, on, frame) && made) this.port.postMessage({ type: 'layerKey', track, pitch, velocity, on })
      })
      try {
        warmUp(module, sampleRate)
        warmCalls(this.engine)
      } catch {
        // It only saves time later.
      }
      this.launchPtr = alloc(this.engine.x, 16)
    } catch (error) {
      this.fail(error)
    }
  }

  fail(error) {
    this.failed = true
    this.port.postMessage({ type: 'failed', message: String(error?.message ?? error) })
  }

  receive(message) {
    const { x, handle } = this.engine
    switch (message.type) {
      case 'plan': {
        const code = this.engine.plan(message.words, true)
        if (code === 11) this.port.postMessage({ type: 'refused', code, serial: message.serial })
        else if (code) this.port.postMessage({ type: 'refused', code })
        else if (message.waitForRooms) this.roomWait = message.serial
        // At rest too the page hears that a looper has come or gone, and one that is pressed runs by itself.
        if (this.looped || x.bl_loops(handle, 0, 0)) this.quiet = false
        return
      }
      case 'families':
        // On the side: compiling takes many times as long as a block.
        WebAssembly.compile(message.wasm).then((module) => {
          this.engine.join(module)
          this.port.postMessage({ type: 'families' })
        }).catch((error) => this.port.postMessage({ type: 'families', error: String(error?.message ?? error) }))
        return
      case 'roomsReady':
        if (this.roomWait === message.serial) this.roomWait = undefined
        return
      case 'begin':
      case 'write':
      case 'drop':
      case 'beginPaged':
      case 'writePiece':
      case 'readyPiece':
      case 'dropPiece':
        this.incoming.push(message)
        // During playback `process` takes them one by one: Firefox delivers every waiting message before it renders
        // again, and a long file would keep it from doing so.
        if (!x.bl_playing(handle)) while (this.incoming.length) this.takeIn()
        return
      case 'reference': {
        const { settings } = message
        if (!this.measuring && !!settings !== !!this.reference) x.bl_measure(handle, !!settings)
        if (!settings) this.reference = null
        else {
          if (settings.channels) this.reference = new ReferenceMonitor(sampleRate, settings)
          this.reference?.select(settings)
        }
        return
      }
      case 'measure':
        if (message.action || !this.reference) x.bl_measure(handle, message.action)
        this.measuring = !!message.action
        this.report()
        return
      case 'showLoad':
        this.showLoad = message.on
        return
      case 'readLoop': {
        const { device, at, frames, id } = message
        const bytes = frames * 4
        const ptr = alloc(x, 2 * bytes)
        const total = x.bl_loop_read(handle, device, at, ptr, frames, ptr + bytes, frames) >>> 0
        const parts = [0, bytes].map((offset) => new Float32Array(x.memory.buffer, ptr + offset, frames).slice(0, Math.max(0, total - at)))
        x.blood_free(ptr, 2 * bytes)
        this.port.postMessage({ type: 'loop', id, total, parts }, parts.map((part) => part.buffer))
        return
      }
      case 'readLayers':
        this.port.postMessage({ type: 'loop', id: message.id, read: this.layersOfLoops.read(message.device, message.from, message.count) })
        return
      case 'pressLoop':
        x.bl_loop_press(handle, message.device, message.which)
        this.quiet = false
        return
      case 'watch':
        this.watching = x.bl_watch(handle, message.device) ? message.device >>> 0 : 0
        this.report()
        return
      case 'view':
        if (message.anew) lend(x, [new Uint32Array(0)], (ptr, length) => x.bl_view(handle, ptr, length))
        this.views = lend(x, [Uint32Array.from(message.sources)], (ptr, length) => x.bl_view(handle, ptr, length)) ? message.sources.length : 0
        this.report()
        return
      case 'ears':
        this.ears.set(message.way)
        return
      case 'evenOut':
        this.room.set(message.sides)
        return
      case 'guard':
        for (const guard of this.guards) guard.set(message.on)
        return
      case 'goOn':
        for (const guard of this.guards) guard.release()
        return
      case 'hear':
        this.heard.set(message.inputs)
        this.quiet = false
        return
      case 'clicks':
        x.bl_click(handle, message.level, message.sound, message.parts, message.song)
        return
      case 'outlets':
        message.sources.forEach(({ track, after }, i) => x.bl_outlet(handle, i, track, after ? 2 : 1, message.later))
        for (let i = message.sources.length; i < this.outlets; i++) x.bl_outlet(handle, i, 0, 0, 0)
        this.outlets = message.sources.length
        return
      case 'second':
        if (lend(x, [Uint32Array.from(message.marks)], (ptr, length) => x.bl_second(handle, message.what, ptr, length))) this.second = message.what > 0
        return
      case 'skipLate':
        x.bl_skip_late(handle, message.on)
        return
      case 'reach': {
        const reach = new Map(message.list.map(({ device, frames }) => [device, frames]))
        for (const device of this.reach.keys()) if (!reach.has(device)) this.closeBus(device), x.bl_outside(handle, device, 0, false)
        for (const [device, frames] of reach) x.bl_outside(handle, device, frames, this.buses.has(device))
        this.reach = reach
        return
      }
      case 'openBus': {
        const { device } = message
        const late = (times) => this.port.postMessage({ type: 'late', device, times })
        this.closeBus(device)
        this.buses.set(device, new BusStream({ ...message, rate: sampleRate, late }))
        this.listen(this.engine, this.buses.get(device), message.sources)
        x.bl_outside(handle, device, this.reach.get(device) ?? 0, true)
        return
      }
      case 'streamLanes': {
        const { track, device, lanes } = message
        const bus = this.buses.get(device)
        const played = this.played.get(track)?.stream
        const stream = bus ?? played
        if (stream && 'sources' in message) this.listen(this.engine, stream, message.sources)
        if (bus) bus.moves = lanes
        if (played) played.lanes = lanes
        return
      }
      case 'streamNotes':
        this.played.get(message.track)?.stream.sing(message.song)
        return
      case 'closeBus':
        this.closeBus(message.device)
        return
      case 'live':
        // Heard in the block that comes next.
        if (this.turned === message.track && !message.past) {
          this.midi = message.midi ?? 0
          x.bl_note_key(handle, message.pitch, message.velocity, message.on)
        } else if (!message.midi) this.key(message.track, message.pitch, message.velocity, message.on)
        return
      case 'lead':
        this.lead(message.track, message.pitch, message.velocity, message.on)
        return
      case 'repeat':
        x.bl_repeat(handle, message.step)
        this.repeats = message.step > 0
        return
      case 'repeatKey': {
        const { track, pitch, velocity, on } = message
        if (on) this.repeating = track
        // What still sounds of it ends now.
        if (x.bl_repeat_key(handle, pitch, velocity, on)) this.hit(track, [[0, pitch, 0]])
        return
      }
      case 'repeatPress':
        x.bl_repeat_press(handle, message.pitch, message.pressure)
        return
      case 'noteEffects':
        // Keys that came before this message still go the old way.
        this.turn(1)
        if (this.turned !== message.track) this.changeEffects(new Float64Array(0))
        this.changeEffects(message.words)
        if (this.turned !== message.track || !message.words.length) this.midi = 0
        this.turned = message.words.length ? message.track : 0
        return
      case 'watchHeld':
        this.held.watch(message.place)
        return
      case 'letGo':
        x.bl_let_held_go(handle, message.place, message.key)
        return
      case 'layers':
        this.turn(1)
        this.layered = message.words.length ? message.track : 0
        this.layers.set(message.words)
        this.chains.set(message.chains ?? [])
        return
      case 'played': {
        const { id, track } = message
        this.endPlayed(track)
        const stream = new PlayedStream({ ...message, rate: sampleRate })
        this.played.set(track, { id, stream })
        this.listen(this.engine, stream, message.sources)
        this.turnPlayed(track)
        this.quiet = false
        return
      }
      case 'express':
        x.bl_express(handle, message.track, message.pitch, message.bend, message.brightness, message.pressure)
        return
      case 'wheels': {
        const { track, bend, modulation, pressure } = message
        // Do not let a bad id wrap to another track at the u32 boundary.
        if (Number.isInteger(track) && track > 0 && track <= 0xffffffff && Number.isFinite(bend) && Number.isFinite(modulation) && Number.isFinite(pressure)) {
          for (const id of [track, ...(this.layered === track ? [...this.layers.tracks(), ...this.chains.tracks()] : [])]) {
            x.bl_wheels(handle, id, bend, modulation, pressure)
            this.wheels.set(id, [bend, modulation, pressure])
            this.turnPlayed(id)
          }
        }
        return
      }
      case 'pedal': {
        const { track, value } = message
        if (!Number.isInteger(track) || track <= 0 || track > 0xffffffff || !Number.isFinite(value)) return
        this.played.get(track)?.stream.pedal(value)
        if (!message.streamOnly && x.bl_pedal(handle, track, value)) this.quiet = false
        return
      }
      case 'control':
        if (Number.isInteger(message.setting) && Number.isFinite(message.value)) this.played.get(message.track)?.stream.control(message.setting, message.value)
        return
      case 'launch':
        this.launches.push(message)
        return
      case 'launches':
        // In one message, so that no block comes between them.
        this.launches.push(...message.all)
        return
      case 'count':
        this.dropLaunches()
        if (this.count) this.answerCount(-1)
        this.count = message
        return
      case 'play':
        x.bl_play(handle, message.at)
        break
      case 'stop':
        for (const track of this.played.keys()) this.endPlayed(track)
        x.bl_stop(handle)
        break
      case 'seek':
        x.bl_seek(handle, message.at)
        break
    }
    // A newer transport command supersedes launches and a count that have not started yet.
    this.dropLaunches()
    if (this.count) this.answerCount(-1)
    this.starts = 0
    this.until = null
    this.seq = message.seq
    this.report()
  }

  /** Plays what repeating keys do in the next block, and tells the page when that is heard. */
  hit(track, rows) {
    if (!rows.length) return
    const { x, handle } = this.engine
    // The page plays the hits on synths outside the computer.
    this.midi = 0
    for (const [frame, pitch, velocity] of rows) {
      // Effects on notes work block by block.
      if (this.turned === track) x.bl_note_key(handle, pitch, velocity, velocity > 0)
      else this.key(track, pitch, velocity, velocity > 0, frame)
    }
    const late = currentFrame + x.bl_latency(handle)
    this.port.postMessage({ type: 'hits', track, hits: rows.map(([frame, pitch, velocity]) => ({ pitch, velocity, time: (late + frame) / sampleRate })) })
  }

  /** Starts or ends a note of a track, and of those that play its notes, at a frame of the next block. */
  key(track, pitch, velocity, on, frame = 0) {
    // A hardware instrument has no voice in the engine. Return the keys after the effects.
    if (this.midi && this.turned === track) {
      this.port.postMessage({ type: 'midiKey', midi: this.midi, track, pitch, velocity, on })
      this.lead(track, pitch, velocity, on)
    } else this.chains.play(track, pitch, velocity, on, frame)
    // A held key also ends after its track has lost its layers.
    if (this.layered === track || !on) for (const note of this.layers.key(pitch, velocity, on)) this.chains.play(...note, frame)
  }

  /** Starts or ends a note of an instrument, here or in the companion. False if it is in neither. */
  sound(track, pitch, velocity, on, frame) {
    const { x, handle } = this.engine
    const played = this.played.get(track)
    if (played) {
      played.stream.note(pitch, velocity, on, frame)
      this.lead(track, pitch, velocity, on)
    } else if (!(frame ? x.bl_live_at(handle, frame, track, pitch, velocity, on) : x.bl_live(handle, track, pitch, velocity, on))) return false
    this.quiet = false
    return true
  }

  /** Has a note that sounds elsewhere play the effects that take their notes from its track. */
  lead(track, pitch, velocity, on) {
    this.engine.x.bl_live(this.engine.handle, track, pitch, velocity, on)
  }

  /** Has the instrument play what the effects make of the keys. */
  turn(frames) {
    if (this.turned) for (const [pitch, velocity] of this.engine.keys(frames)) this.key(this.turned, pitch, velocity, velocity > 0)
    this.chains.turn(frames)
  }

  changeEffects(words) {
    for (const pitch of this.engine.noteEffects(words)) this.key(this.turned, pitch, 0, false)
  }

  takeIn() {
    const { type, id, channels, frames, pieceFrames, piece, at, parts, force, now } = this.incoming.shift()
    const { x, handle } = this.engine
    if (type === 'drop') {
      if (now) x.bl_sample_drop(handle, id)
      else if (!x.bl_sample_release(handle, id)) this.leaving.add(id)
    } else if (type === 'begin') {
      this.leaving.delete(id)
      if (force) this.leave(x.bl_sample_drop)
      this.answer(this.engine.begin(id, channels, frames))
    } else if (type === 'beginPaged') {
      this.leaving.delete(id)
      if (force) this.leave(x.bl_sample_drop)
      this.answer(this.engine.beginPaged(id, channels, frames, pieceFrames))
    } else if (type === 'writePiece') {
      this.answer(this.engine.writePiece(id, piece, at, parts), { position: this.made() })
    } else if (type === 'readyPiece') {
      this.answer(this.engine.readyPiece(id, piece))
    } else if (type === 'dropPiece') {
      this.answer(this.engine.dropPiece(id, piece))
    } else this.answer(this.engine.write(id, at, parts), { position: this.made() })
  }

  /** Lets go of the samples that the page dropped before, those that `drop` of the engine accepts. */
  leave(drop) {
    for (const id of this.leaving) if (drop(this.engine.handle, id)) this.leaving.delete(id)
  }

  /** `more` for a write says where the song was when it arrived. */
  answer(ok, more) {
    this.port.postMessage({ type: 'answer', ok, ...more })
  }

  answerCount(frame) {
    const { x, handle } = this.engine
    this.port.postMessage({ type: 'count', seq: this.count.seq, frame, latency: x.bl_latency(handle) })
    this.count = null
  }

  answerLaunch(code, frame = -1, beat = 0) {
    const { x, handle } = this.engine
    this.port.postMessage({ type: 'launch', seq: this.launches.shift().seq, code, frame, beat, asked: currentFrame, latency: x.bl_latency(handle) })
  }

  dropLaunches() {
    while (this.launches.length) this.answerLaunch(LATER)
  }

  /** Hands the waiting launches to the engine, which refuses them while it jumps or changes plans. */
  launch() {
    const { x, handle } = this.engine
    let changed = false
    while (this.launches.length) {
      const { seq, action, id, expected, grid, at } = this.launches[0]
      const code = x.bl_launch(handle, seq, action, id, expected, grid, at, this.launchPtr, 2) >>> 0
      if (code === LATER) break
      if (code) this.answerLaunch(code)
      else {
        const [wait, beat] = new Float64Array(x.memory.buffer, this.launchPtr, 2)
        this.answerLaunch(0, currentFrame + wait, beat)
        changed = true
      }
    }
    if (changed) this.report()
  }

  /** Goes to the next level that takes something away, and says what it was. */
  shed() {
    const { x, handle } = this.engine
    for (let level = this.level + 1; level <= SHED_MAX; level++) {
      const what = x.bl_shed(handle, level)
      if (!what) continue
      this.level = level
      this.port.postMessage({ type: 'shed', what: what === 1 ? 'voices' : 'effects' })
      return
    }
  }

  /** At rest nothing has to give way any more. */
  rest() {
    this.load.reset()
    if (!this.level) return
    this.level = 0
    this.engine.x.bl_shed(this.engine.handle, 0)
    this.port.postMessage({ type: 'shed', what: '' })
  }

  turnPlayed(track) {
    const wheels = this.wheels.get(track)
    if (wheels) this.played.get(track)?.stream.turn(...wheels)
  }

  endPlayed(track) {
    const played = this.played.get(track)
    if (!played) return
    const { id, stream } = played
    this.played.delete(track)
    this.port.postMessage({ type: 'played', id, lead: stream.lead })
    stream.end()
  }

  closeBus(device) {
    this.buses.get(device)?.end()
    if (this.buses.delete(device)) this.engine.x.bl_outside(this.engine.handle, device, this.reach.get(device) ?? 0, false)
  }

  /** Where the engine makes sound, in seconds, which is ahead of what is heard by the delay of the effects. */
  made() {
    const { x, handle } = this.engine
    return x.bl_position(handle) + x.bl_latency(handle) / sampleRate
  }

  /** `ahead` is how many frames of this block are already in the position. */
  report(ahead = 0) {
    const { x, handle } = this.engine
    const playing = !!x.bl_playing(handle)
    const peaks = this.engine.meters()
    this.elapsed = 0
    // Echoes can be further apart than reports, so silent meters alone do not mean it is over.
    this.quiet = !playing && !x.bl_ringing(handle) && peaks.every((peak) => peak === 0)
    if (this.quiet) this.rest()
    const state = { type: 'state', seq: this.seq, position: x.bl_position(handle), time: (currentFrame + ahead) / sampleRate, made: this.made(), playing, ringing: !playing && !!x.bl_ringing(handle), mixing: !!x.bl_mixes_live(handle), peaks }
    // How long a count-in still goes on.
    const wait = (this.starts - currentFrame - ahead) / sampleRate
    if (wait > 0) state.wait = wait
    const launches = pull(x, Float64Array, (ptr, length) => x.bl_launches(handle, ptr, length))
    if (this.heard.on) state.latency = x.bl_latency(handle)
    if (launches.length) state.launches = launches
    // First the tempo of a row, then four numbers for each switch that came by itself. The third is how long ago it was.
    const switches = pull(x, Float64Array, (ptr, length) => x.bl_switches(handle, ptr, length))
    if (switches.length > 1 || (switches.length && switches[0] !== this.pace)) {
      this.pace = switches[0]
      for (let i = 3; i < switches.length; i += 4) switches[i] = this.next - switches[i]
      state.switches = switches
    }
    if (this.measuring || this.reference) {
      const values = pull(x, Float32Array, (ptr, length) => x.bl_measured(handle, ptr, length))
      if (this.measuring) state.measured = values
      if (this.reference && Number.isFinite(values[4]) && values[4] > -70) this.reference.mix = values[4]
    }
    if (playing && this.reference) state.comparison = this.reference.comparison()
    if (this.showLoad) state.load = this.load.last
    if (this.watching) state.effect = { device: this.watching, values: pull(x, Float32Array, (ptr, length) => x.bl_watched(handle, ptr, length)) }
    if (this.views) state.views = Array.from({ length: this.views }, (_, i) => pull(x, Float32Array, (ptr, length) => x.bl_viewed(handle, i, ptr, length)))
    const cuts = pull(x, Float64Array, (ptr, length) => x.bl_cuts(handle, ptr, length))
    if (cuts.length) state.cuts = cuts
    const loops = pull(x, Float64Array, (ptr, length) => x.bl_loops(handle, ptr, length))
    if (loops.length) state.loops = loops
    this.looped = loops.length > 0
    this.layersOfLoops.tidy(loops)
    this.port.postMessage(state, [peaks.buffer])
  }

  process([input], outputs) {
    const [left, right] = outputs[0]
    if (this.failed) return false
    this.next = currentFrame
    try {
      // Only here does currentFrame identify the first frame we are about to play.
      if (this.count) {
        const { x, handle } = this.engine
        const { at, beats, seq, until } = this.count
        const valid = Number.isFinite(at) && Number.isInteger(beats * 4) && beats >= 0 && beats <= 0xffffffff
        const wait = valid ? x.bl_count_in(handle, at, beats) >>> 0 : 0
        this.answerCount(wait ? currentFrame + wait : -1)
        this.starts = currentFrame + wait
        this.until = wait && Number.isFinite(until) && until > at ? until : null
        this.seq = seq
        this.report()
      }
      if (this.until !== null && this.made() + left.length / sampleRate + FADE_S >= this.until) {
        this.until = null
        this.engine.x.bl_stop(this.engine.handle)
      }
      if (this.launches.length) this.launch()
      this.heard.give(input)
      if (this.repeats) this.hit(this.repeating, this.engine.hits(left.length))
      this.turn(left.length)
      this.held.look(left.length)
      if (this.played.size) {
        const at = this.engine.x.bl_playing(this.engine.handle) ? Math.round(this.made() * sampleRate) : undefined
        const here = this.engine.x.bl_position(this.engine.handle) * sampleRate
        const waits = this.chains.waits()
        for (const [track, { stream }] of this.played) {
          const on = stream.pull(left, right, at, waits, here)
          this.engine.played(track, left, right)
          if (!on) this.endPlayed(track)
        }
      }
      for (const bus of this.buses.values()) bus.before(this.engine, left.length)
      if (!this.roomWait && !this.incoming.length) this.engine.x.bl_room_step?.(this.engine.handle)
      if (!this.incoming.length) this.engine.x.bl_warm_step?.(this.engine.handle)
      const position = this.reference ? this.engine.x.bl_position(this.engine.handle) : 0
      const busy = this.load.overloaded(() => this.engine.render(left.length, true), left.length)
      if (busy && !this.quiet) this.shed()
      if (this.looped) this.layersOfLoops.turn()
      left.set(this.engine.left)
      right.set(this.engine.right)
      this.next = currentFrame + left.length
      const song = outputs[1]
      for (let i = 0; i < this.outlets; i++) this.engine.outlet(i, song[2 * i], song[2 * i + 1])
      if (this.second) this.engine.second(outputs[2][0], outputs[2][1])
      for (const { stream } of this.played.values()) stream.after()
      for (const bus of this.buses.values()) bus.after(this.engine, left.length)
      this.reference?.apply(left, right, position, this.engine.x.bl_playing(this.engine.handle))
      this.ears.apply(left, right)
      this.room.apply(left, right)
      const tooLoud = this.guards[0].apply(left, right)
      const secondToo = this.second && this.guards[1].apply(outputs[2][0], outputs[2][1])
      if (tooLoud || secondToo) {
        // The page finds the loudest track in this report.
        this.report(left.length)
        this.port.postMessage({ type: 'tooLoud' })
      }
      if (this.incoming.length) this.takeIn()
      else if (this.leaving.size && (this.leaveIn -= left.length) <= 0) {
        this.leaveIn = sampleRate / 10
        this.leave(this.engine.x.bl_sample_release)
      }
      this.elapsed += left.length
      // Once stopped, one last report shows the meters at zero and then the page can rest.
      if (!this.quiet && this.elapsed >= sampleRate / REPORTS_PER_SECOND) this.report(left.length)
    } catch (error) {
      left.fill(0)
      right.fill(0)
      this.fail(error)
    }
    return true
  }
}

registerProcessor('bloodline-engine', Player)
