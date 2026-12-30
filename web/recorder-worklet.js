// The audio thread's side of recording: passes the input to the page in chunks numbered by frame. See recorder.js.

// The most sound that ever waits here before the page has it, about 20 ms.
const CHUNK = 1024
const LEVELS_PER_SECOND = 30

class Recorder extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.channels = processorOptions.channels
    this.closed = false
    this.take = null
    // The first frame this has not seen yet.
    this.next = 0
    this.peaks = new Float32Array(this.channels)
    this.elapsed = 0
    this.port.onmessage = ({ data }) => this.receive(data)
  }

  receive({ type, id, at }) {
    if (type === 'start') {
      this.take = { id, from: at, to: Infinity, begun: false, parts: null, at: 0, filled: 0 }
    } else if (type === 'stop' && this.take?.id === id) {
      this.take.to = at
      if (at <= this.next) this.finish()
    } else if (type === 'close') {
      if (this.take) this.finish()
      this.closed = true
    }
  }

  /** Adds the wanted part of this block. `input` has no channels while the source delivers nothing. */
  record(input, frames) {
    const { take } = this
    const end = Math.min(take.to - currentFrame, frames)
    let from = Math.max(take.from - currentFrame, 0)
    if (!take.begun && from < end) {
      take.begun = true
      this.port.postMessage({ type: 'begin', id: take.id, at: currentFrame + from })
    }
    while (input.length && from < end) {
      const frame = currentFrame + from
      // After missing frames a new chunk starts, so its number shows the gap.
      if (take.parts && take.at + take.filled !== frame) this.send()
      if (!take.parts) {
        take.parts = Array.from({ length: this.channels }, () => new Float32Array(CHUNK))
        take.at = frame
        take.filled = 0
      }
      const count = Math.min(end - from, CHUNK - take.filled)
      take.parts.forEach((part, i) => part.set(input[i].subarray(from, from + count), take.filled))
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
  }

  level(input, frames) {
    input.forEach((data, i) => {
      for (const value of data) this.peaks[i] = Math.max(this.peaks[i], Math.abs(value))
    })
    this.elapsed += frames
    if (this.elapsed < sampleRate / LEVELS_PER_SECOND) return
    this.port.postMessage({ type: 'level', peaks: this.peaks })
    this.peaks.fill(0)
    this.elapsed = 0
  }

  // The output stays silent. It only connects this node to the speakers, so that every browser runs it.
  process([input], [[output]]) {
    if (this.closed) return false
    this.level(input, output.length)
    if (this.take) this.record(input, output.length)
    this.next = currentFrame + output.length
    return true
  }
}

registerProcessor('bloodline-recorder', Recorder)
