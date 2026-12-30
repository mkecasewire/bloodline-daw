// Clip job entry point. Keep the existing runner's verification, input checks, watchdog and
// disposable workers. DaisySP needs a different worker ABI from its default Faust one.
import { checkPlugin, runPlugin } from '../web-effects.js'
import { collection } from './collection.js'

function DaisyWorker() {
  return new Worker(new URL('./daisy.js', import.meta.url), { type: 'module' })
}

export async function processClip({ channels, rate, offset, dur, settings }, progress) {
  const options = { Worker: DaisyWorker, progress }
  const { effect, values } = settings
  const item = Number.isInteger(effect) && collection[effect]
  if (!item || !Array.isArray(values) || values.length !== item.settings.length) throw Error('Unknown web effect or settings')
  const params = Object.fromEntries(item.settings.map(({ name }, i) => [name, values[i]]))
  if ((item.id === 'soap' || item.id === 'tremolo') && !Number.isInteger(values[2])) {
    throw Error('Choose either 0 or 1 for the switch.')
  }
  if (params.Centre >= rate / 2) throw Error('Choose a centre frequency below half the recording rate.')
  const url = new URL('./' + item.id + '.wasm', import.meta.url)
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw Error('Could not load ' + item.name)
  const bytes = await response.arrayBuffer()
  const handle = await checkPlugin(bytes, { ...item, channels: channels.length }, options)

  // Start the filter and oscillator at the clip boundary, even on a trimmed recording.
  const frames = Math.ceil(dur * rate)
  const start = Math.min(Math.round(offset * rate), Math.max(0, channels[0].length - frames))
  const end = start + frames
  const input = channels.map((channel) => channel.slice(start, end))
  return runPlugin(handle, { rate, channels: input, offset: 0, dur, settings: params }, options)
}

if (typeof WorkerGlobalScope !== 'undefined') {
  globalThis.onmessage = async ({ data }) => {
    try {
      const result = await processClip(data, progress => {
        if (progress < 1) postMessage({ progress })
      })
      postMessage(result, result.channels.map((channel) => channel.buffer))
    } catch (error) {
      postMessage({ error: error.message || 'The web effect failed.' })
    }
  }
}
