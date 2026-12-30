// Records what a node sends to the speakers, and how long the audio thread was held up.
class Tap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.blocks = []
    this.last = 0
    this.stall = 0
    this.port.onmessage = () => {
      this.port.postMessage({ blocks: this.blocks, stall: this.stall })
      this.blocks = []
      this.last = this.stall = 0
    }
  }

  process([input]) {
    const now = Date.now()
    if (this.last) this.stall = Math.max(this.stall, now - this.last)
    this.last = now
    const left = input[0] ?? new Float32Array(128)
    this.blocks.push([left.slice(), (input[1] ?? left).slice()])
    return true
  }
}
registerProcessor('tap', Tap)
