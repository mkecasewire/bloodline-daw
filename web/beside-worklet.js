// Send straight to the driver worker. Four usual quanta per message keep the message rate down.
const PIECE = 512

class Beside extends AudioWorkletProcessor {
  constructor() {
    super()
    this.left = new Float32Array(PIECE)
    this.right = new Float32Array(PIECE)
    this.used = 0
    this.port.onmessage = ({ data }) => {
      if (!data) this.to?.close()
      this.to = data
    }
  }

  process([input], [[silent]]) {
    if (!this.to) return this.to !== null
    // Never write into the browser output. Keep the preview clock moving even between notes.
    for (let i = 0; i < silent.length; i++) {
      this.left[this.used] = input[0]?.[i] ?? 0
      this.right[this.used] = input[1]?.[i] ?? this.left[this.used]
      if (++this.used === PIECE) {
        const { left, right } = this
        this.to.postMessage({ left, right, rate: sampleRate }, [left.buffer, right.buffer])
        this.left = new Float32Array(PIECE)
        this.right = new Float32Array(PIECE)
        this.used = 0
      }
    }
    return true
  }
}

registerProcessor('bloodline-beside', Beside)
