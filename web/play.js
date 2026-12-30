// The page keeps the recording. Only the worklet knows exactly when it heard a key.
class Take {
  chunks = []
  notes = []
  held = new Map()

  key(pitch, velocity, time) {
    const prior = this.held.get(pitch)
    if (prior) {
      prior.end = time
      this.held.delete(pitch)
    }
    if (velocity) {
      const note = { pitch, velocity, start: time }
      this.held.set(pitch, note)
      this.notes.push(note)
    }
  }

  join(rate, frames) {
    for (const note of this.held.values()) note.end = frames / rate
    const channels = [new Float32Array(frames), new Float32Array(frames)]
    let at = 0
    for (const { left, right } of this.chunks) {
      const count = Math.min(left.length, frames - at)
      channels[0].set(left.subarray(0, count), at)
      channels[1].set(right.subarray(0, count), at)
      at += count
    }
    return { rate, channels, notes: this.notes }
  }
}

const index = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff
const key = (v) => index(v) && v < 128

/**
 * Open a live stereo instrument. The caller supplies and resumes the context and owns it after close().
 * choose takes a catalogue kind (101 synth, 103 drums, 104 FM, 105 wavetable) and a zero-based preset.
 * Omit the preset for the default sound. set takes a catalogue parameter index and its plain value.
 * note takes a MIDI pitch and a velocity from 0 to 1. sustain and arp take booleans.
 *
 * Call capture(), then await finish() for { rate, channels, notes }. The two Float32Arrays contain the
 * player output before downstream effects. Notes describe keys before sustain and arpeggiation, with
 * pitch, velocity, start and end in seconds from capture. Held keys are clipped at either boundary.
 */
export async function openPlayer(context, destination = context.destination) {
  const rate = context.sampleRate
  if (!(rate >= 8000 && rate <= 192000)) throw Error('Unsupported sample rate')
  const [wasm] = await Promise.all([
    fetch(new URL('./play.wasm', import.meta.url)).then((response) => {
      if (!response.ok) throw Error('Could not load play.wasm')
      return response.arrayBuffer()
    }),
    context.audioWorklet.addModule(new URL('./play-worklet.js', import.meta.url)),
  ])
  if (context.state === 'closed') throw Error('The audio context is closed')
  const node = new AudioWorkletNode(context, 'bloodline-live', {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { wasm },
  })
  let take
  let failure
  let rejectOpen
  const send = (message) => {
    if (failure) throw failure
    node.port.postMessage(message)
  }
  const silence = () => send({ type: 'silence' })
  const hide = () => { if (document.hidden) silence() }
  const state = () => { if (context.state === 'closed') close() }

  function close(error = Error('Player closed')) {
    if (failure) return
    failure = error
    globalThis.window?.removeEventListener('blur', silence)
    globalThis.document?.removeEventListener('visibilitychange', hide)
    context.removeEventListener('statechange', state)
    node.port.postMessage({ type: 'close' })
    node.port.close()
    node.disconnect()
    rejectOpen?.(error)
    take?.reject?.(error)
    take = null
  }

  await new Promise((resolve, reject) => {
    rejectOpen = reject
    context.addEventListener('statechange', state)
    node.onprocessorerror = () => close(Error('The live instrument stopped'))
    node.port.onmessage = ({ data }) => {
      if (data.type === 'ready') return resolve()
      if (!take) return
      if (data.type === 'audio') take.chunks.push(data)
      if (data.type === 'key') take.key(data.pitch, data.velocity, data.frame / rate)
      if (data.type === 'done') {
        try {
          take.resolve(take.join(rate, data.frames))
        } catch (error) {
          take.reject(error)
        }
        take = null
      }
    }
    try {
      node.connect(destination)
    } catch (error) {
      close(error)
    }
  })
  rejectOpen = null
  globalThis.window?.addEventListener('blur', silence)
  globalThis.document?.addEventListener('visibilitychange', hide)

  return {
    choose(kind, preset = 0xffffffff) {
      if (index(kind) && index(preset)) send({ type: 'choose', kind, preset })
    },
    set(param, value) {
      if (index(param) && Number.isFinite(value)) send({ type: 'set', param, value })
    },
    note(pitch, velocity) {
      if (key(pitch) && Number.isFinite(velocity) && velocity >= 0 && velocity <= 1) {
        send({ type: 'note', pitch, velocity })
      }
    },
    release(pitch) {
      if (key(pitch)) send({ type: 'release', pitch })
    },
    sustain(down) { send({ type: 'sustain', value: !!down }) },
    arp(enabled) { send({ type: 'arp', value: !!enabled }) },
    silence,
    capture() {
      if (take) throw Error('Already capturing')
      send({ type: 'capture' })
      take = new Take()
    },
    async finish() {
      if (!take || take.resolve) throw Error('No capture in progress')
      return new Promise((resolve, reject) => {
        take.resolve = resolve
        take.reject = reject
        send({ type: 'finish' })
      })
    },
    close,
  }
}
