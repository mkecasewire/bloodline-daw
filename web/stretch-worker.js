// Stretches one recording away from the page, which would otherwise freeze for seconds.
import { instantiate, stretch } from './wasm.js'

onmessage = ({ data: { wasm, change, sample } }) => {
  const channels = stretch(instantiate(new WebAssembly.Module(wasm)), change, sample)
  postMessage(channels, channels.map((data) => data.buffer))
}
