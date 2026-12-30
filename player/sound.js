import { loadEngine } from '../audio.js'
import { chunks, planSamples } from '../wasm.js'
import { checkSize } from './source.js'

async function resample({ channels, rate }, frames, target) {
  if (rate === target) return channels
  const offline = new OfflineAudioContext(channels.length, frames, target)
  const buffer = offline.createBuffer(channels.length, channels[0].length, rate)
  channels.forEach((data, channel) => buffer.copyToChannel(data, channel))
  const source = new AudioBufferSourceNode(offline, { buffer })
  source.connect(offline.destination)
  source.start()
  const result = await offline.startRendering()
  return channels.map((_, i) => result.getChannelData(i))
}

// One context per opened song. Wait for every write before starting at the requested position.
export function output(state, fail) {
  const context = new AudioContext()
  let port
  let seq = 0
  const waiting = []

  function close() {
    if (context.state !== 'closed') context.close()
    port?.close()
    for (const resolve of waiting.splice(0)) resolve(false)
  }

  async function send(message, transfer = []) {
    if (context.state === 'closed') throw Error('Playback cancelled.')
    const accepted = await new Promise((resolve) => {
      waiting.push(resolve)
      port.postMessage(message, transfer)
    })
    if (!accepted) throw Error('The engine could not load this audio.')
  }

  async function prepare(plan, samples) {
    if (!context.audioWorklet) throw Error('Playback needs HTTPS or localhost with AudioWorklet support.')
    const [wasm] = await Promise.all([
      loadEngine(), context.resume(), context.audioWorklet.addModule(new URL('../worklet.js', import.meta.url)),
    ])
    const node = new AudioWorkletNode(context, 'bloodline-engine', {
      numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm },
    })
    node.onprocessorerror = () => fail('The audio engine stopped.')
    port = node.port
    port.onmessage = ({ data }) => {
      if (data.type === 'answer') waiting.shift()?.(data.ok)
      if (data.type === 'failed' || data.type === 'refused') fail('The engine could not play this project.')
      if (data.type === 'state' && data.seq === seq) state(data)
    }
    node.connect(context.destination)
    let bytes = 0
    for (const id of planSamples(plan)) {
      const sample = samples.get(id)
      const frames = Math.max(1, Math.round(sample.channels[0].length * context.sampleRate / sample.rate))
      bytes += frames * sample.channels.length * 4
      checkSize(bytes)
      const channels = await resample(sample, frames, context.sampleRate)
      await send({ type: 'begin', id, channels: channels.length, frames })
      let batch = []
      for (const { at, parts } of chunks(channels)) {
        const copies = parts.map((part) => part.slice())
        batch.push(send({ type: 'write', id, at, parts: copies }, copies.map((copy) => copy.buffer)))
        if (batch.length === 8) {
          await Promise.all(batch)
          batch = []
        }
      }
      await Promise.all(batch)
    }
  }

  return {
    close, prepare,
    mix: (words) => port.postMessage({ type: 'plan', words }),
    command(type, at) {
      if (type === 'play') context.resume().catch(() => fail('Could not start audio.'))
      port.postMessage({ type, at, seq: ++seq })
    },
  }
}
