// Makes the engine trap once, for real, while it renders: creating a 'trap' node sets it off.
import { Engine } from './engine.js'

// (module (func (export "t") unreachable))
const bytes = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 116, 0, 0, 10, 5, 1, 3, 0, 0, 11]
const { t: trap } = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(bytes))).exports

let armed = false
const { render } = Engine.prototype
Engine.prototype.render = function (frames) {
  if (armed) {
    armed = false
    trap()
  }
  render.call(this, frames)
}

registerProcessor(
  'trap',
  class extends AudioWorkletProcessor {
    constructor() {
      super()
      armed = true
    }
    process() {
      return false
    }
  },
)
