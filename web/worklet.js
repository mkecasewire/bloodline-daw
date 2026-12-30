// The audio thread: runs engine.wasm and reports position and meters.
import { Engine } from './engine.js'

const REPORTS_PER_SECOND = 30

class Player extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.failed = false
    // Number of the last transport command, echoed so the page can ignore reports from before it.
    this.seq = 0
    this.elapsed = 0
    this.quiet = true
    // Messages about samples that still have to be carried out, in order.
    this.incoming = []
    this.port.onmessage = ({ data }) => {
      if (this.failed) return
      try {
        this.receive(data)
      } catch (error) {
        this.fail(error)
      }
    }
    try {
      this.engine = new Engine(new WebAssembly.Module(processorOptions.wasm), sampleRate)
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
        const code = this.engine.plan(message.words)
        if (code === 11) this.port.postMessage({ type: 'refused', code, serial: message.serial })
        else if (code) this.port.postMessage({ type: 'refused', code })
        return
      }
      case 'begin':
      case 'write':
      case 'drop':
        this.incoming.push(message)
        // During playback `process` takes them one by one: Firefox delivers every waiting message before it renders
        // again, and a long file would keep it from doing so.
        if (!x.bl_playing(handle)) while (this.incoming.length) this.takeIn()
        return
      case 'play':
        x.bl_play(handle, message.at)
        break
      case 'stop':
        x.bl_stop(handle)
        break
      case 'seek':
        x.bl_seek(handle, message.at)
        break
    }
    this.seq = message.seq
    this.report()
  }

  takeIn() {
    const { type, id, channels, frames, at, parts } = this.incoming.shift()
    if (type === 'drop') return this.engine.x.bl_sample_drop(this.engine.handle, id)
    const ok = type === 'begin' ? this.engine.begin(id, channels, frames) : this.engine.write(id, at, parts)
    this.port.postMessage({ type: 'answer', ok })
  }

  report() {
    const { x, handle } = this.engine
    const playing = !!x.bl_playing(handle)
    const peaks = this.engine.meters()
    this.elapsed = 0
    this.quiet = !playing && peaks.every((peak) => peak === 0)
    this.port.postMessage({ type: 'state', seq: this.seq, position: x.bl_position(handle), playing, peaks }, [
      peaks.buffer,
    ])
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0]
    if (this.failed) return false
    try {
      this.engine.render(left.length)
      left.set(this.engine.left)
      right.set(this.engine.right)
      if (this.incoming.length) this.takeIn()
      this.elapsed += left.length
      // Once stopped, one last report shows the meters at zero and then the page can rest.
      if (!this.quiet && this.elapsed >= sampleRate / REPORTS_PER_SECOND) this.report()
    } catch (error) {
      left.fill(0)
      right.fill(0)
      this.fail(error)
    }
    return true
  }
}

registerProcessor('bloodline-engine', Player)
