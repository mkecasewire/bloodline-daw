// Renders and encodes audio exports off the main thread so the interface stays responsive and can cancel cleanly.
import { exportStems } from './stems.js'
import { rest } from './wasm.js'
import { exportMix, resampleChannels } from './wav.js'

let active = null
// What waits for a recording, by its id. Stems ask for one at a time, because all of them may not fit in memory.
const asked = new Map()

function ask(id) {
  return new Promise((resolve) => {
    asked.set(id, resolve)
    globalThis.postMessage({ type: 'need', id })
  })
}

/** Exports every track on its own. `saved` is the project as `app_save` gives it, in UTF-8. */
function stems({ wasm, plan, saved, projectRate, settings }, onProgress, signal) {
  return exportStems(
    {
      module: new WebAssembly.Module(wasm),
      rate: settings.rate >= 8000 && settings.rate <= 192000 ? Math.round(settings.rate) : projectRate,
      plan,
      saved: JSON.parse(new TextDecoder().decode(saved)),
      sample: async (id, rate) => {
        const found = await ask(id)
        return found && { channels: resampleChannels(found.channels, found.rate, rate) }
      },
      bits: settings.bits,
      range: settings.range === 'song' ? 'song' : [settings.start_s, settings.end_s],
      effects: settings.effects,
      groups: settings.groups,
    },
    onProgress,
    signal,
  )
}

globalThis.onmessage = async ({ data }) => {
  if (data?.type === 'cancel') {
    active?.abort()
    return
  }
  if (data?.type === 'playing') {
    rest(data.playing)
    return
  }
  if (data?.type === 'sample') {
    asked.get(data.id)?.(data.sample)
    asked.delete(data.id)
    return
  }
  const controller = new AbortController()
  active = controller
  let lastReport = 0
  function report(value, stage) {
    const now = performance.now()
    if (value < 1 && now - lastReport < 40) return
    lastReport = now
    globalThis.postMessage({ type: 'progress', value, stage })
  }
  try {
    if (data.settings.stems) {
      const result = await stems(data, (value) => report(value, 'Exporting the tracks…'), controller.signal)
      globalThis.postMessage({ type: 'stems', ...result })
      return
    }
    const { wasm, plan, samples, projectRate, settings } = data
    const sampleMap = new Map(samples.map((s) => [s.id, { rate: s.rate, channels: s.channels }]))
    const module = new WebAssembly.Module(wasm)
    const result = await exportMix({
      module,
      plan,
      samples: sampleMap,
      projectRate,
      settings,
      deferCompressed: true,
      signal: controller.signal,
      onProgress: report,
    })
    if (result.deferred) {
      const transfer = result.mix.blocks.flat().map((c) => c.buffer)
      globalThis.postMessage({ type: 'encode-main', result }, transfer)
    } else {
      const buffers = result.parts.map((part) => (part.byteOffset === 0 && part.byteLength === part.buffer.byteLength ? part.buffer : part.slice().buffer))
      globalThis.postMessage(
        {
          type: 'done',
          buffers,
          mime: result.mime,
          format: result.format,
          bytes: result.bytes,
          peakDb: result.peakDb,
          lufs: result.lufs,
          clippedDb: result.clippedDb,
          missing: result.missing,
        },
        buffers,
      )
    }
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      globalThis.postMessage({ type: 'cancelled' })
    } else {
      globalThis.postMessage({ type: 'error', message: error?.message || 'Export failed' })
    }
  } finally {
    if (active === controller) active = null
  }
}
