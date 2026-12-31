// Brings the second output from the context of the engine to that of another device. One processor runs in each.
import { ClockFollower } from './second-output.js'

// Frames in one message.
const PIECE = 512

class Send extends AudioWorkletProcessor {
  constructor() {
    super()
    this.to = null
    this.over = false
    this.filled = 0
    this.pair = [new Float32Array(PIECE), new Float32Array(PIECE)]
    this.port.onmessage = ({ data }) => {
      this.to = data
      this.over = !data
    }
  }

  process([input]) {
    if (this.over) return false
    if (!this.to || !input.length) return true
    this.pair[0].set(input[0], this.filled)
    this.pair[1].set(input[1] ?? input[0], this.filled)
    this.filled += input[0].length
    if (this.filled >= PIECE) {
      this.to.postMessage(this.pair, this.pair.map(({ buffer }) => buffer))
      this.pair = [new Float32Array(PIECE), new Float32Array(PIECE)]
      this.filled = 0
    }
    return true
  }
}

class Play extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.follower = new ClockFollower(processorOptions.rate, sampleRate)
    this.port.onmessage = ({ data }) => {
      data.onmessage = ({ data: [left, right] }) => this.follower.push(left, right)
    }
  }

  process(_, [output]) {
    this.follower.pull(output[0], output[1])
    return true
  }
}

registerProcessor('bloodline-second-send', Send)
registerProcessor('bloodline-second-play', Play)
