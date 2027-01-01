// Decodes WAV and AIFF files and brings samples to another rate off the main thread, with engine.wasm's `wave` and `convert` exports.
import { decodeWaveBlob } from './decode.js'
import { instantiate } from './wasm.js'
import { partAtRate, sampleAtRate } from './wav.js'

// Made for the first file, whose message brings the bytes.
let exports
// Goes on with a long recording once the page has put its last piece away.
let goOn

onmessage = async ({ data: { next, wasm, file, pick, pieceFrames, sample, rate, part } }) => {
  if (next) return goOn()
  const take = pieceFrames && ((piece) => new Promise((resolve) => {
    goOn = resolve
    postMessage({ piece }, piece.channels.map((c) => c.buffer))
  }))
  try {
    exports ??= instantiate(new WebAssembly.Module(wasm))
    const result = part ? await partAtRate(exports, sample, rate, part.skip, part.count) : sample ? await sampleAtRate(exports, sample, rate) : await decodeWaveBlob(exports, file, rate, { pick, take, pieceFrames })
    if (!result) {
      postMessage({ ok: false })
      return
    }
    const transfer = result.channels?.map((c) => c.buffer) ?? []
    postMessage({ ok: true, sample: result }, transfer)
  } catch (error) {
    postMessage({ ok: false, error: error?.message || String(error) })
  }
}
