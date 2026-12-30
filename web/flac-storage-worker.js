// Background worker for bit-for-bit FLAC storage compression and decoding using engine.wasm.
import { compressAndVerify, decodeFlacSample } from './flac-storage.js'
import { instantiate } from './wasm.js'

let exports = null

globalThis.onmessage = ({ data }) => {
  const { seq, type, wasm } = data
  try {
    if (wasm) exports = instantiate(new WebAssembly.Module(wasm))
    if (!exports) throw Error('FLAC worker has no audio engine')
    if (type === 'compress') {
      const result = compressAndVerify(exports, data.sample)
      const transfer = result ? [result.data.buffer, result.frameSizes.buffer] : []
      globalThis.postMessage({ seq, ok: true, result }, transfer)
    } else if (type === 'decode') {
      const result = decodeFlacSample(exports, data.record)
      const transfer = result.channels.map((ch) => ch.buffer)
      globalThis.postMessage({ seq, ok: true, result }, transfer)
    } else {
      throw Error(`Unknown FLAC worker request: ${type}`)
    }
  } catch (error) {
    globalThis.postMessage({ seq, ok: false, message: error?.message || 'FLAC storage failed' })
  }
}
