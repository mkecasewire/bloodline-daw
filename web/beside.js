// Web Audio previews on the driver's clock. The song never passes through this context.
import { ClockFollower } from './second-output.js'

/** Call on a fresh preview context before giving it to any player. Its original destination gets only silence. */
export async function openBeside(context, output) {
  const speakers = context.destination
  const input = context.createGain()
  input.channelCount = 2
  input.channelCountMode = 'explicit'
  // Never offer the browser device's other channels as pairs on the driver.
  Object.defineProperty(input, 'maxChannelCount', { value: 2 })
  Object.defineProperty(context, 'destination', { value: input, configurable: true })

  let node
  let closed = false
  function close() {
    if (closed) return
    closed = true
    context.removeEventListener('statechange', changed)
    input.disconnect()
    node?.port.postMessage(null)
    node?.disconnect()
    // Keep this old context silent even if a file finishes loading after the driver changed.
  }
  function changed() {
    if (context.state === 'closed') close()
  }
  context.addEventListener('statechange', changed)
  // An error of the browser's device ends nothing: the driver may have just taken that device, and the silent sink needs none.
  try {
    // Firefox has no silent sink. The worklet still leads to the real destination so that the graph keeps running.
    if (context.setSinkId) {
      try { await context.setSinkId({ type: 'none' }) } catch { /* A silent output works here too. */ }
    }
    await context.audioWorklet.addModule(new URL('./beside-worklet.js', import.meta.url))
    if (!closed && context.state !== 'closed') {
      node = new AudioWorkletNode(context, 'bloodline-beside', {
        channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [1],
      })
      node.onprocessorerror = close
      node.port.postMessage(output.beside, [output.beside])
      input.connect(node)
      node.connect(speakers)
    } else close()
    return { close }
  } catch (error) {
    close()
    throw error
  }
}

/** In the driver worker. Add to the main pair only, after the engine has separated the other outputs. */
export class BesideMixer {
  #port
  #clock
  #left
  #right

  constructor(port, rate) {
    this.#port = port
    port.onmessage = ({ data: { left, right, rate: sourceRate } }) => {
      this.#clock ??= new ClockFollower(sourceRate ?? rate, rate)
      this.#clock.push(left, right)
    }
  }

  mix(left, right) {
    if (!this.#clock) return
    if (this.#left?.length !== left.length) {
      this.#left = new Float32Array(left.length)
      this.#right = new Float32Array(left.length)
    }
    this.#clock.pull(this.#left, this.#right)
    for (let i = 0; i < left.length; i++) {
      left[i] += this.#left[i]
      right[i] += this.#right[i]
    }
  }

  close() {
    this.#port.close()
    this.#clock = null
  }
}
