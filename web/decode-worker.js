// Decodes WAV and AIFF files and brings samples to another rate off the main thread, with engine.wasm's `wave` and `convert` exports.
import { decodeWaveBlob } from './decode.js'
import { instantiate } from './wasm.js'
import { partAtRate, sampleAtRate } from './wav.js'

// Made for the first file, whose message brings the bytes.
let exports

onmessage = async ({ data: { wasm, file, pick, sample, rate, part } }) => {
  try {
    exports ??= instantiate(new WebAssembly.Module(wasm))
    const result = part ? await partAtRate(exports, sample, rate, part.skip, part.count) : sample ? await sampleAtRate(exports, sample, rate) : await decodeWaveBlob(exports, file, rate, { pick })
    if (!result) {
      postMessage({ ok: false })
      return
    }
    const transfer = result.channels.map((c) => c.buffer)
    postMessage({ ok: true, sample: result }, transfer)
  } catch (error) {
    postMessage({ ok: false, error: error?.message || String(error) })
  }
}
