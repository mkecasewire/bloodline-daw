// Converts the audio of an imported Live set away from the page. The first message brings the engine's bytes.
import { instantiate, warp } from './wasm.js'

let x
onmessage = ({ data: { wasm, source, sample } }) => {
  if (wasm) {
    x = instantiate(new WebAssembly.Module(wasm))
    return
  }
  try {
    const channels = warp(x, source, sample)
    postMessage({ channels }, channels.map((data) => data.buffer))
  } catch (error) {
    postMessage({ error: error.message })
  }
}
