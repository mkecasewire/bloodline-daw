// Converts the audio of an imported Live set away from the page, which would otherwise freeze for seconds.
import { instantiate, straighten } from './wasm.js'

onmessage = ({ data: { wasm, source, sample } }) => {
  const channels = straighten(instantiate(new WebAssembly.Module(wasm)), source, sample)
  postMessage(channels, channels.map((data) => data.buffer))
}
