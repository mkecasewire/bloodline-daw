// The audio thread's side of recording: passes the input to the page in chunks numbered by frame. See recorder.js.

// The most sound that ever waits here before the page has it, about 20 ms.
const CHUNK = 1024
const LEVELS_PER_SECOND = 30
// The channels of the song are numbered from here on; those before are the device's.
const SONG = 32

// A take that waits for sound begins this long before it, but not before the last one ended. It takes several loud
// hundredths of a second within one second, so that a click alone starts nothing. In seconds.
const BEFORE = 0.5
const WINDOW = 0.01
const WITHIN = 1
const ENOUGH = 8
// As much sound is kept, so that the page may be busy for a while between two takes.
const KEPT = 4

const NOTHING = []

/** Finds where sound begins and ends that is louder than `mark`, and keeps the last seconds of the channels in `use`. */
class Listener {
  constructor({ mark, quiet }, use, from) {
    this.mark = mark
    this.quiet = quiet
    this.use = use
    this.ring = use.map(() => new Float32Array(Math.ceil(KEPT * sampleRate)))
    // The last loud windows, the oldest at `at`.
    this.loud = new Float64Array(ENOUGH)
    this.wait(from)
  }

  /** Listens for the next beginning, which is not before the frame `from`. */
  wait(from) {
    this.least = from
    // Where the next take begins, once there is enough sound.
    this.start = -1
    this.loud.fill(-Infinity)
    this.at = 0
    this.last = from
    this.peak = 0
    this.window = from
  }

  /** Keeps a block, which ends before the frame `end`, and listens to it. */
  hear(input, song, frames, end) {
    for (let i = 0; i < this.use.length; i++) {
      const channel = this.use[i]
      const data = channel < SONG ? input[channel] : song[channel - SONG]
      const ring = this.ring[i]
      for (let k = 0, at = (end - frames) % ring.length; k < frames; k++, at = at + 1 === ring.length ? 0 : at + 1) {
        const value = data ? data[k] : 0
        ring[at] = value
        this.peak = Math.max(this.peak, Math.abs(value))
      }
    }
    if (end - this.window < WINDOW * sampleRate) return
    if (this.peak >= this.mark) {
      this.last = end
      this.loud[this.at] = this.window
      this.at = (this.at + 1) % ENOUGH
      const first = this.loud[this.at]
      if (this.start < 0 && end - first <= WITHIN * sampleRate) this.start = Math.max(this.least, Math.round(first - BEFORE * sampleRate))
    }
    this.peak = 0
    this.window = end
  }

  isOver(end) {
    return this.quiet > 0 && end - this.last >= this.quiet * sampleRate
  }
}

class Recorder extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.channels = processorOptions.channels
    this.closed = false
    this.take = null
    // While takes wait for sound, also between them.
    this.listener = null
    // The first frame this has not seen yet.
    this.next = 0
    // Whether the device has delivered anything yet.
    this.delivered = false
    this.peaks = new Float32Array(this.channels)
    // The peaks of the song's channels, of which there can be none.
    this.songPeaks = new Float32Array(0)
    // Empty chunks. The page sends them back, so that nothing is allocated here while it keeps up.
    this.spare = []
    this.elapsed = 0
    this.port.onmessage = ({ data }) => this.receive(data)
  }

  receive({ type, id, at, use, sound, wait, mark, spare, channels }) {
    if (type === 'start') {
      this.spare.push(...spare)
      this.take = { id, use, sound, device: use.some((channel) => channel < SONG), from: at, to: Infinity, begun: false, parts: null, at: 0, filled: 0, wait: !!wait }
      if (!wait) this.listener = null
      else this.listener ??= new Listener(wait, use, this.next)
    } else if (type === 'mark') {
      if (this.listener) this.listener.mark = mark
    } else if (type === 'spare') {
      if (this.take) this.spare.push(...spare)
    } else if (type === 'song') {
      this.songPeaks = new Float32Array(channels)
    } else if (type === 'stop') {
      this.listener = null
      if (this.take?.id !== id) return
      this.take.to = at
      if (at <= this.next) this.finish()
    } else if (type === 'close') {
      this.listener = null
      if (this.take) this.finish()
      this.closed = true
    }
  }

  /** The first frame of the block with sound in it that is recorded of the song, or its length. */
  firstSound(song, frames) {
    let first = frames
    for (const channel of this.take.use) {
      const data = channel < SONG ? undefined : song[channel - SONG]
      if (!data) continue
      for (let i = 0; i < first; i++) if (data[i] !== 0) first = i
    }
    return first
  }

  /** Adds the wanted part of this block. `input` has no channels while the source delivers nothing. */
  record(input, song, frames) {
    const { take } = this
    const end = Math.min(take.to - currentFrame, frames)
    let from = Math.max(take.from - currentFrame, 0)
    if (take.sound && !take.begun) from = Math.max(from, this.firstSound(song, frames))
    if (!take.begun && from < end) {
      take.begun = true
      this.port.postMessage({ type: 'begin', id: take.id, at: currentFrame + from, opening: !this.delivered })
    }
    const missFrom = this.lost ? Math.max(from, this.lost[0] - currentFrame) : end
    const missTo = this.lost ? Math.min(end, this.lost[1] - currentFrame) : end
    if (take.device && missFrom < missTo) {
      this.port.postMessage({ type: 'gap', id: take.id, at: currentFrame + missFrom, frames: missTo - missFrom })
    }
    // Without a device nothing can be missing: a song that is not there is silent.
    while ((input.length || !take.device) && from < end) {
      const frame = currentFrame + from
      // After missing frames a new chunk starts, so its number shows the gap.
      if (take.parts && take.at + take.filled !== frame) this.send()
      if (!take.parts) {
        take.parts = take.use.map(() => this.spare.pop() ?? new Float32Array(CHUNK))
        take.at = frame
        take.filled = 0
      }
      const count = Math.min(end - from, CHUNK - take.filled)
      take.parts.forEach((part, i) => {
        const channel = take.use[i]
        const data = channel < SONG ? input[channel] : song[channel - SONG]
        if (data) {
          for (let k = 0; k < count; k++) {
            const at = from + k
            part[take.filled + k] = channel < SONG && at >= missFrom && at < missTo ? 0 : data[at]
          }
        } else part.fill(0, take.filled, take.filled + count)
      })
      take.filled += count
      from += count
      if (take.filled === CHUNK) this.send()
    }
    if (take.to <= currentFrame + frames) this.finish()
  }

  /** Records a take that waits for sound, whose block has been heard already. The first time, what came before goes along. */
  recordHeard(input, song, frames) {
    const { take, listener } = this
    const next = currentFrame + frames
    if (take.begun) {
      this.record(input, song, frames)
      if (!this.take || !listener?.isOver(next)) return
      listener.wait(next)
      return this.finish(true)
    }
    if (!listener && take.to <= next) this.finish()
    if (!listener || listener.start < 0) return
    const [{ length }] = listener.ring
    const begin = Math.max(listener.start, next - length)
    take.begun = true
    this.port.postMessage({ type: 'begin', id: take.id, at: begin })
    for (let frame = begin; frame < next; ) {
      const count = Math.min(CHUNK, next - frame, length - (frame % length))
      take.parts = listener.ring.map((ring) => {
        const part = this.spare.pop() ?? new Float32Array(CHUNK)
        part.set(ring.subarray(frame % length, (frame % length) + count))
        return part
      })
      take.at = frame
      take.filled = count
      this.send()
      frame += count
    }
  }

  send() {
    const { id, at, filled } = this.take
    const parts = this.take.parts.map((part) => part.subarray(0, filled))
    this.take.parts = null
    this.port.postMessage({ type: 'audio', id, at, parts, clock: Date.now() }, parts.map((part) => part.buffer))
  }

  /** `quiet` says that the take ended by itself. */
  finish(quiet = false) {
    if (this.take.parts) this.send()
    const { id } = this.take
    this.take = null
    this.spare.length = 0
    this.port.postMessage({ type: 'done', id, quiet })
  }

  measure(channels, peaks) {
    for (let i = 0; i < peaks.length; i++) {
      const data = channels[i]
      if (data) for (let k = 0; k < data.length; k++) peaks[i] = Math.max(peaks[i], Math.abs(data[k]))
    }
  }

  level(input, song, frames) {
    this.measure(input, this.peaks)
    this.measure(song, this.songPeaks)
    this.elapsed += frames
    if (this.elapsed < sampleRate / LEVELS_PER_SECOND) return
    this.port.postMessage({ type: 'level', peaks: this.peaks, song: this.songPeaks, at: currentFrame + frames, clock: Date.now() })
    this.peaks.fill(0)
    this.songPeaks.fill(0)
    this.elapsed = 0
  }

  // The output stays silent. It only connects this node to the speakers, so that every browser runs it.
  process([input, song = NOTHING], [[output]]) {
    if (this.closed) return false
    if (input.length) this.delivered = true
    this.level(input, song, output.length)
    this.listener?.hear(input, song, output.length, currentFrame + output.length)
    if (this.take?.wait) this.recordHeard(input, song, output.length)
    else if (this.take) this.record(input, song, output.length)
    this.next = currentFrame + output.length
    return true
  }
}

registerProcessor('bloodline-recorder', Recorder)
