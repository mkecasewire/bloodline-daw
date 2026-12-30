// This disposable worker is specific to the five verified, fixed-memory modules.
import { pluginMath, checkAudio } from '../web-effects.js'
import { collection } from './collection.js'

function render(job, item) {
  const { module, entry, channels, rate, offset, dur, settings } = job
  checkAudio(entry, job)
  const env = Object.create(null)
  for (const name of item.imports) env[name] = pluginMath[name]
  const values = item.settings.map(({ name }) => settings[name])
  while (values.length < 4) values.push(0)

  const length = channels[0].length
  for (const [index, channel] of channels.entries()) {
    // The two sides of a stereo recording never share a filter's state.
    const { init, process, memory } = new WebAssembly.Instance(module, { env }).exports
    const buffer = memory.buffer
    const address = init(rate, ...values)
    if (buffer.byteLength !== 131072 || address < 0 || address % 4 || address + 512 > buffer.byteLength) {
      throw Error('The effect did not supply a valid audio buffer.')
    }
    const block = new Float32Array(buffer, address, 128)
    for (let i = 0; i < length; i += 128) {
      const n = Math.min(128, length - i)
      for (let j = 0; j < n; j++) {
        const value = channel[i + j]
        if (!Number.isFinite(value)) throw Error('The recording contains a non-finite sample.')
        block[j] = value
      }
      process(n)
      if (memory.buffer !== buffer) throw Error('The effect changed its memory.')
      for (let j = 0; j < n; j++) {
        if (!Number.isFinite(block[j]) || Math.abs(block[j]) > 16) throw Error('The effect returned unsafe audio.')
        channel[i + j] = block[j]
      }
      if (i % 32768 === 0) postMessage({ progress: (index + i / length) / channels.length })
    }
  }
  postMessage({ channels, offset, dur }, channels.map((c) => c.buffer))
}

globalThis.onmessage = async ({ data }) => {
  try {
    const item = collection.find((entry) => entry.sha256 === data.entry.sha256)
    if (!item) throw Error('This effect is not in the collection.')
    if (data.bytes) {
      // checkPlugin verified the exact reviewed binary before starting this worker.
      const module = await WebAssembly.compile(data.bytes)
      const imports = WebAssembly.Module.imports(module)
      if (imports.length !== item.imports.length || imports.some(({ module, kind, name }, i) =>
        module !== 'env' || kind !== 'function' || name !== item.imports[i])) {
        throw Error('Unexpected imports in the web effect.')
      }
      postMessage({ module })
    } else render(data, item)
  } catch (error) {
    postMessage({ error: error.message || 'The web effect failed.' })
  }
}
