// One live instrument. Commands take effect at the next block boundary, on the same clock as capture.
import { alloc, instantiate } from './wasm.js'

const BLOCK = 4096

class Live extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.port.onmessage = ({ data }) => this.receive(data)
    this.x = instantiate(new WebAssembly.Module(processorOptions.wasm))
    this.handle = this.x.play_open(sampleRate)
    if (!this.handle) throw Error('Could not start the instrument')
    this.left = alloc(this.x, BLOCK * 4)
    this.right = alloc(this.x, BLOCK * 4)
    this.views()
    this.keys = new Float64Array(128)
    this.audio = { type: 'audio', left: new Float32Array(BLOCK), right: new Float32Array(BLOCK) }
    this.recording = false
    this.port.postMessage({ type: 'ready' })
  }

  // A change of instrument can grow wasm memory and detach the old views.
  views() {
    this.l = new Float32Array(this.x.memory.buffer, this.left, BLOCK)
    this.r = new Float32Array(this.x.memory.buffer, this.right, BLOCK)
  }

  key(pitch, velocity) {
    this.keys[pitch] = velocity
    if (this.recording) this.port.postMessage({ type: 'key', pitch, velocity, frame: this.frames })
  }

  releaseKeys() {
    for (let i = 0; i < 128; i++) if (this.keys[i]) this.key(i, 0)
  }

  receive({ type, pitch, velocity, kind, preset, param, value }) {
    const x = this.x
    const h = this.handle
    if (!h) return
    switch (type) {
      case 'choose':
        if (x.play_choose(h, kind, preset)) this.releaseKeys()
        this.views()
        break
      case 'set':
        x.play_set(h, param, value)
        break
      case 'note':
        if (x.play_note(h, pitch, velocity)) this.key(pitch, velocity)
        break
      case 'release':
        if (x.play_release(h, pitch)) this.key(pitch, 0)
        break
      case 'sustain':
        x.play_sustain(h, value)
        break
      case 'arp':
        x.play_arp(h, value)
        break
      case 'silence':
        x.play_silence(h)
        this.releaseKeys()
        break
      case 'capture':
        this.recording = true
        this.frames = 0
        for (let i = 0; i < 128; i++) if (this.keys[i]) this.key(i, this.keys[i])
        break
      case 'finish':
        this.recording = false
        if (this.frames % BLOCK) this.port.postMessage(this.audio)
        this.port.postMessage({ type: 'done', frames: this.frames })
        break
      case 'close':
        x.play_close(h)
        this.handle = 0n
        break
    }
  }

  process(inputs, outputs) {
    if (!this.handle) return false
    const left = outputs[0][0]
    const right = outputs[0][1]
    const n = left.length
    if (!this.x.play_render(this.handle, this.left, n, this.right, n)) return true
    // Reuse the same arrays. postMessage copies each full chunk before the next block overwrites it.
    for (let i = 0; i < n; i++) {
      left[i] = this.l[i]
      right[i] = this.r[i]
      if (this.recording) {
        const at = this.frames++ % BLOCK
        this.audio.left[at] = left[i]
        this.audio.right[at] = right[i]
        if (at === BLOCK - 1) this.port.postMessage(this.audio)
      }
    }
    return true
  }
}

registerProcessor('bloodline-live', Live)
