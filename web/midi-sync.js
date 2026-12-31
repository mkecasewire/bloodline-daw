import { outputTimestamp } from './output-time.js'

// MIDI clock is 24 pulses per quarter note. Song Position counts groups of six pulses.
const CLOCK = 0xf8, START = 0xfa, CONTINUE = 0xfb, STOP = 0xfc, POSITION = 0xf2
const PPQ = 24
const EPS = 1e-7
// In ms, for outputs that cannot take back what was sent, as in Chromium: how far beyond the slowest recent update signals
// go out, and how late a clock may be before the beat starts anew.
const SPARE = 40, LATE = 100
// Both the reports of where the song is and the clock of the sound come in steps. Only a larger difference than this many ms
// is a jump; smaller ones count as a mean of this many updates.
const JUMP = 60, MEAN = 50
// ms that the playhead may run on past the end of a loop before the report of the engine takes it back.
const OVERRUN = 300
// When the last message of a closed sender leaves such an output.
const leaving = new WeakMap()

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
 * Each {port, offset} owns its MIDIOutput queue. Offset in ms is positive for a later signal. Without `clear`, less is sent
 * ahead, and everything new comes behind what is on its way.
 */
export function createMidiSender({ context, player, outputs, ahead = 100 }) {
  if (!Number.isFinite(ahead) || ahead <= 0) throw RangeError('Use a positive scheduling interval')
  const devices = outputs.map(({ port, offset = 0 }) => {
    if (!Number.isFinite(offset)) throw RangeError('Use a finite MIDI offset')
    return { port, offset, pending: [], last: leaving.get(port) ?? -Infinity }
  })
  let previous, updated, slowest = 0, settled = 1

  function update() {
    const clock = typeof context === 'function' ? context() : context
    const time = clock.currentTime
    const stamp = outputTimestamp(clock)
    const now = stamp.performanceTime
    const audible = now + (time - stamp.contextTime) * 1000
    const measured = player.position()
    const bpm = player.tempo()
    const playing = player.playing()
    let loop = player.loop?.()
    if (!(bpm > 0 && bpm <= 1000 && measured >= 0 && Number.isFinite(measured)) ||
        (loop && !(loop.start >= 0 && loop.end - loop.start >= 0.25))) throw Error('Invalid transport')
    const period = 60000 / bpm
    // A song that is beyond its loop does not go back.
    if (loop && measured >= loop.end + (previous?.playing && previous.loop ? OVERRUN / period : 0)) loop = undefined
    const moved = previous?.playing ? (audible - previous.audible) * previous.bpm / 60000 : 0
    const predicted = previous && wrap(previous.beat + moved, previous.loop)
    let off = previous ? measured - predicted : 0
    // At the end of a loop one of the two may be round already.
    if (playing && loop && Math.min(measured, predicted) >= loop.start - JUMP / period) {
      const length = loop.end - loop.start
      off -= Math.round(off / length) * length
    }
    const goesOn = playing && previous?.playing
    const jump = !previous || Math.abs(off) > (goesOn ? JUMP / period : EPS) ||
      previous.loop?.start !== loop?.start || previous.loop?.end !== loop?.end
    const changed = jump || playing !== previous.playing || previous.bpm !== bpm
    settled = goesOn && !jump ? Math.min(MEAN, settled + 1) : 1
    const shift = settled > 1 ? off / settled : 0
    const beat = settled > 1 ? predicted + shift : measured
    slowest = Math.min(ahead, Math.max(now - (updated ?? now), slowest * 0.98))
    updated = now
    for (const device of devices) {
      const { port, offset } = device
      const at = audible + offset
      device.next -= shift * period
      device.pending = device.pending.filter((message) => message.at > now)
      function send(data, at) {
        port.send(data, at)
        device.last = Math.max(device.last, at)
        if (at > now) device.pending.push({ data, at, beat: device.beat, restart: device.restart })
      }
      const behind = (at) => (device.last >= at ? device.last + 1 : at)
      // Discard the old forecast. Preserve clocks still on their way to the speakers before the change.
      const late = playing && device.next < now - (port.clear ? 1 : LATE)
      if (changed || late) {
        const restart = jump || late || playing !== previous.playing
        if (port.clear) {
          const until = at - (restart ? 3 : EPS)
          const keep = device.pending.filter((message) => message.at < until)
          const taken = device.pending.find((message) => message.at >= until)
          // A new tempo goes on with the first message that was taken back.
          if (taken) Object.assign(device, { beat: taken.beat, restart: taken.restart })
          port.clear()
          device.last = Math.min(device.last, now)
          for (const message of keep) {
            port.send(message.data, message.at)
            device.last = Math.max(device.last, message.at)
          }
          device.pending = keep
        }
        let from = at
        if (previous?.playing && restart) {
          const stop = behind(playing ? at - 3 : at)
          send([STOP], stop)
          if (playing) from = stop + 3
        } else if (device.last > at - 3) from = device.last + 3
        if (!playing) {
          if (jump) send(pointer(beat), behind(at + 1))
          continue
        }
        if (restart) {
          // Song Position is only valid while stopped. Enter on the next representable sixteenth.
          device.beat = Math.ceil((beat + (from - at) / period) * 4 - EPS) / 4
          device.next = at + (device.beat - beat) * period
          device.restart = true
        } else {
          // The clocks on their way stay, and the first one after them follows the new tempo.
          let to = device.beat - beat
          const length = loop ? loop.end - loop.start : Infinity
          if (to < -length / 2) to += length
          else if (to > length / 2) to -= length
          device.next = at + to * period
        }
      }
      if (!playing) continue
      const horizon = port.clear ? audible + ahead + Math.max(0, offset) : Math.max(now + Math.min(ahead, slowest + SPARE), at + slowest)
      while (true) {
        // Late clocks catch up at twice the speed instead of all at once.
        const due = Math.max(device.next, now, device.last + (device.restart ? 3 : period / PPQ / 2))
        if (due >= horizon) break
        if (loop && device.beat >= loop.end - EPS) {
          const boundary = device.next - (device.beat - loop.end) * period
          send([STOP], behind(boundary - 3))
          device.beat = Math.ceil(loop.start * 4 - EPS) / 4
          device.next = boundary + (device.beat - loop.start) * period
          device.restart = true
          continue
        }
        if (device.restart) {
          if (device.beat > 0) send(pointer(device.beat), due - 2)
          send([device.beat === 0 ? START : CONTINUE], due - 1)
          device.restart = false
        }
        send([CLOCK], due)
        device.next += period / PPQ
        device.beat += 1 / PPQ
      }
    }
    previous = { audible, beat, bpm, playing, loop: loop && { ...loop } }
  }

  function close() {
    for (const device of devices) {
      const { port } = device
      // An unplugged one may refuse everything.
      if (port.state === 'disconnected') continue
      port.clear?.()
      if (previous?.playing) port.send([STOP], port.clear ? undefined : device.last = Math.max(0, device.last + 1))
      if (!port.clear) leaving.set(port, device.last)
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
