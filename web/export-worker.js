// Renders and encodes audio exports off the main thread so the interface stays responsive and can cancel cleanly.
import { exportMix } from './wav.js'

let active = null

globalThis.onmessage = async ({ data }) => {
  if (data?.type === 'cancel') {
    active?.abort()
    return
  }
  const controller = new AbortController()
  active = controller
  try {
    const { wasm, plan, samples, projectRate, settings } = data
    const sampleMap = new Map(samples.map((s) => [s.id, { rate: s.rate, channels: s.channels }]))
    const module = new WebAssembly.Module(wasm)
    let lastReport = 0
    const result = await exportMix({
      module,
      plan,
      samples: sampleMap,
      projectRate,
      settings,
      deferCompressed: true,
      signal: controller.signal,
      onProgress(value, stage) {
        const now = performance.now()
        if (value >= 1 || now - lastReport >= 40) {
          lastReport = now
          globalThis.postMessage({ type: 'progress', value, stage })
        }
      },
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
