// The guard against far too loud sound for what is heard without the engine. `web/to-ears.js` puts it right before the speakers.
import { createGuard } from './guard.js'

class PreviewGuard extends AudioWorkletProcessor {
  constructor() {
    super()
    const guard = (this.guard = createGuard(sampleRate))
    this.port.onmessage = ({ data }) => (data === 'goOn' ? guard.release() : guard.set(data))
  }

  process([input], [output]) {
    // Without a sound the input has no channels.
    if (input.length < 2) return true
    output[0].set(input[0])
    output[1].set(input[1])
    if (this.guard.apply(output[0], output[1])) this.port.postMessage('tooLoud')
    return true
  }
}

registerProcessor('bloodline-preview-guard', PreviewGuard)
