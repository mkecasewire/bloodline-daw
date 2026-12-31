import { outputTimestamp } from './output-time.js'

// MIDI clock is 24 pulses per quarter note. Song Position counts groups of six pulses.
const CLOCK = 0xf8, START = 0xfa, CONTINUE = 0xfb, STOP = 0xfc, POSITION = 0xf2
const PPQ = 24
const EPS = 1e-7

function pointer(beat) {
  const n = Math.ceil(beat * 4 - EPS)
  if (n > 16383) throw RangeError('This position is beyond the MIDI song position range')
  return [POSITION, n & 127, n >> 7]
}

function wrap(beat, loop) {
  return loop && beat >= loop.end ? loop.start + (beat - loop.end) % (loop.end - loop.start) : beat
}

/**
 * Call update about every 20 ms, and immediately on transport changes. The player returns position in
 * quarter notes at context.currentTime, tempo in BPM, playing as a boolean, and optionally loop {start, end}.
 * Each {port, offset} owns its MIDIOutput queue. Offset in ms is positive for a later signal.
 * Chrome's outputs have no clear(): what is sent ahead there arrives, so a change follows after it.
 */
export function createMidiSender({ context, player, outputs, ahead = 100 }) {
  if (!Number.isFinite(ahead) || ahead <= 0) throw RangeError('Use a positive scheduling interval')
  const devices = outputs.map(({ port, offset = 0 }) => {
    if (!Number.isFinite(offset)) throw RangeError('Use a finite MIDI offset')
    return { port, offset, pending: [] }
  })
  let previous

  // When a stop is the last word, though a start or a continue is already on its way.
  const lastWord = (device, at) => device.port.clear ? at : device.pending.reduce((late, { data, at }) => data[0] === CLOCK ? late : Math.max(late, at + 1), at)

  function update() {
    const time = context.currentTime
    const stamp = outputTimestamp(context)
    const now = stamp.performanceTime
    const audible = now + (time - stamp.contextTime) * 1000
    const beat = player.position()
    const bpm = player.tempo()
    const playing = player.playing()
    const loop = player.loop?.()
    if (!(bpm > 0 && bpm <= 1000 && beat >= 0 && Number.isFinite(beat)) ||
        (loop && !(loop.start >= 0 && loop.end - loop.start >= 0.25))) throw Error('Invalid transport')
    const moved = previous && previous.playing ? (time - previous.time) * previous.bpm / 60 : 0
    const predicted = previous && wrap(previous.beat + moved, previous.loop)
    const jump = !previous || Math.abs(predicted - beat) > (playing ? 1 / (4 * PPQ) : EPS) ||
      previous.loop?.start !== loop?.start || previous.loop?.end !== loop?.end
    const changed = jump || playing !== previous.playing || previous.bpm !== bpm
    const period = 60000 / bpm
    for (const device of devices) {
      const { port, offset } = device
      const at = audible + offset
      device.pending = device.pending.filter((message) => message.at > now)
      function send(data, at) {
        port.send(data, at)
        if (at > now) device.pending.push({ data, at })
      }
      // Discard the old forecast. Preserve clocks still on their way to the speakers before the change.
      const late = playing && device.next < now - 1
      if (changed || late) {
        const restart = jump || late || playing !== previous.playing || (!port.clear && device.restart)
        if (port.clear) {
          const keep = device.pending.filter((message) => message.at < at - (restart ? 3 : EPS))
          port.clear()
          device.pending = []
          for (const message of keep) send(message.data, message.at)
        }
        // Without clear(), a new start waits until all that is out has arrived.
        const from = port.clear || !restart ? at : device.pending.reduce((late, message) => Math.max(late, message.at + 4), at)
        if (previous?.playing && restart) send([STOP], lastWord(device, playing ? at - 3 : at))
        if (!playing) {
          if (jump) send(pointer(beat), from + 1)
          continue
        }
        if (port.clear || restart) {
          // Song Position is only valid while stopped. Enter on the next representable sixteenth.
          const grid = restart ? 4 : PPQ
          const first = wrap(beat + (from - at) / period, loop)
          device.beat = Math.ceil(first * grid - EPS) / grid
          device.next = from + (device.beat - first) * period
        } else {
          // The clocks that are out still count, and the next one takes the new tempo.
          const gap = device.beat - beat
          device.next = at + (gap < 0 && loop ? gap + loop.end - loop.start : gap) * period
        }
        device.restart = restart
      }
      if (!playing) continue
      while (device.next < audible + ahead + Math.max(0, offset)) {
        if (loop && device.beat >= loop.end - EPS) {
          const boundary = device.next - (device.beat - loop.end) * period
          send([STOP], boundary - 3)
          device.beat = Math.ceil(loop.start * 4 - EPS) / 4
          device.next = boundary + (device.beat - loop.start) * period
          device.restart = true
          continue
        }
        if (device.restart) {
          if (device.beat > 0) send(pointer(device.beat), device.next - 2)
          send([device.beat === 0 ? START : CONTINUE], device.next - 1)
          device.restart = false
        }
        send([CLOCK], device.next)
        device.next += period / PPQ
        device.beat += 1 / PPQ
      }
    }
    previous = { time, beat, bpm, playing, loop: loop && { ...loop } }
  }

  function close() {
    for (const device of devices) {
      device.port.clear?.()
      if (previous?.playing) {
        device.port.send([STOP])
        const last = lastWord(device, 0)
        if (last) device.port.send([STOP], last)
      }
      device.pending = []
    }
    previous = undefined
  }
  return { update, close }
}

// Fit pulse time against pulse number over two beats. Unlike averaging instantaneous BPM, a late
// packet followed by an early one does not bias the estimate upwards.
function fit(samples) {
  const n = samples.length
  const tick = samples.reduce((sum, point) => sum + point.tick, 0) / n
  const time = samples.reduce((sum, point) => sum + point.time, 0) / n
  let variance = 0, covariance = 0
  for (const point of samples) {
    variance += (point.tick - tick) ** 2
    covariance += (point.tick - tick) * (point.time - time)
  }
  const period = covariance / variance
  if (!(period > 0)) return
  return { period, at: (t) => tick + (t - time) / period }
}

/**
 * Feed MIDIMessageEvents to receive, and poll update(performance.now()) even when no messages arrive.
 * player.tempo(bpm) sets the tempo, seek uses quarter notes, and play/stop act on the transport.
 */
export function createMidiFollower({ player, onProblem }) {
  const samples = []
  let clock, last, tick = -1, origin = 0, position = 0, armed = false, playing = false

  function update(now = performance.now()) {
    if (last !== undefined && now - last > Math.max(250, 8 * (clock?.period ?? 100))) {
      if (playing || armed) {
        player.stop()
        onProblem('MIDI clock stopped. Waiting for Start or Continue.')
      }
      playing = armed = false
      samples.length = 0
      last = clock = undefined
      tick = -1
    }
    const beat = playing && clock ? (clock.at(now) - origin) / PPQ : position
    return { playing, locked: !!clock, tempo: clock && 2500 / clock.period, position: Math.max(0, beat) }
  }

  function receive({ data, timeStamp }) {
    update(timeStamp)
    switch (data[0]) {
      case START:
        position = 0
        armed = true
        last = timeStamp
        break
      case CONTINUE:
        armed = true
        last = timeStamp
        break
      case STOP:
        if (playing) {
          position = (tick + 1 - origin) / PPQ
          player.stop()
        }
        playing = armed = false
        break
      case POSITION:
        if (!playing && data.length === 3 && data[1] < 128 && data[2] < 128) {
          position = (data[1] + data[2] * 128) / 4
          player.seek(position)
        }
        break
      case CLOCK: {
        // A gap alone could be two jittery neighbours. Require the phase to have fallen behind too.
        tick++
        if (clock && timeStamp - last > 1.5 * clock.period) {
          const behind = clock.at(timeStamp) - tick
          if (behind > 0.75) tick += Math.round(behind)
        }
        last = timeStamp
        samples.push({ tick, time: last })
        if (samples.length > 48) samples.shift()
        if (samples.length >= 24) clock = fit(samples)
        if (armed) {
          origin = tick - position * PPQ
          player.seek(position)
          player.play()
          playing = true
          armed = false
        }
        if (playing) position = (tick - origin) / PPQ
        if (clock && tick % 6 === 5) {
          player.tempo(2500 / clock.period)
          if (playing) {
            const target = update(timeStamp).position
            if (Math.abs(player.position() - target) > 1 / (2 * PPQ)) player.seek(target)
          }
        }
        break
      }
    }
  }
  return { receive, update }
}
