// The audio thread's side of recording: passes the input to the page in chunks numbered by frame. See recorder.js.

// The most sound that ever waits here before the page has it, about 20 ms.
const CHUNK = 1024
const LEVELS_PER_SECOND = 30
// The channels of the song are numbered from here on; those before are the device's.
const SONG = 32

const NOTHING = []

class Recorder extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.channels = processorOptions.channels
    this.closed = false
    this.take = null
    // The first frame this has not seen yet.
    this.next = 0
    this.peaks = new Float32Array(this.channels)
    // The peaks of the song's channels, of which there can be none.
    this.songPeaks = new Float32Array(0)
    // Empty chunks. The page sends them back, so that nothing is allocated here while it keeps up.
    this.spare = []
    this.elapsed = 0
    this.port.onmessage = ({ data }) => this.receive(data)
  }

  receive({ type, id, at, use, sound, spare, channels }) {
    if (type === 'start') {
      this.spare.push(...spare)
      this.take = { id, use, sound, device: use.some((channel) => channel < SONG), from: at, to: Infinity, begun: false, parts: null, at: 0, filled: 0 }
    } else if (type === 'spare') {
      if (this.take) this.spare.push(...spare)
    } else if (type === 'song') {
      this.songPeaks = new Float32Array(channels)
    } else if (type === 'stop' && this.take?.id === id) {
      this.take.to = at
      if (at <= this.next) this.finish()
    } else if (type === 'close') {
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
      this.port.postMessage({ type: 'begin', id: take.id, at: currentFrame + from })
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
        if (data) for (let k = 0; k < count; k++) part[take.filled + k] = data[from + k]
        else part.fill(0, take.filled, take.filled + count)
      })
      take.filled += count
      from += count
      if (take.filled === CHUNK) this.send()
    }
    if (take.to <= currentFrame + frames) this.finish()
  }

  send() {
    const { id, at, filled } = this.take
    const parts = this.take.parts.map((part) => part.subarray(0, filled))
    this.take.parts = null
    this.port.postMessage({ type: 'audio', id, at, parts, clock: Date.now() }, parts.map((part) => part.buffer))
  }

  finish() {
    if (this.take.parts) this.send()
    this.port.postMessage({ type: 'done', id: this.take.id })
    this.take = null
    this.spare.length = 0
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
    this.port.postMessage({ type: 'level', peaks: this.peaks, song: this.songPeaks })
    this.peaks.fill(0)
    this.songPeaks.fill(0)
    this.elapsed = 0
  }

  // The output stays silent. It only connects this node to the speakers, so that every browser runs it.
  process([input, song = NOTHING], [[output]]) {
    if (this.closed) return false
    this.level(input, song, output.length)
    if (this.take) this.record(input, song, output.length)
    this.next = currentFrame + output.length
    return true
  }
}

registerProcessor('bloodline-recorder', Recorder)
