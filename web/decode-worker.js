// Decodes WAV and AIFF files off the main thread using engine.wasm's `wave` and `convert` exports.
import { decodeWaveBlob } from './decode.js'
import { instantiate } from './wasm.js'

// Made for the first file, whose message brings the bytes.
let exports

onmessage = async ({ data: { wasm, file, rate } }) => {
  try {
    exports ??= instantiate(new WebAssembly.Module(wasm))
    const result = await decodeWaveBlob(exports, file, rate)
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
