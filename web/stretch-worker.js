// Stretches one recording away from the page, which would otherwise freeze for seconds.
import { stretchPart } from './stretch-loop.js'
import { instantiate } from './wasm.js'

onmessage = ({ data: { wasm, change, sample } }) => {
  const channels = stretchPart(instantiate(new WebAssembly.Module(wasm)), change, sample)
  postMessage(channels, channels.map((data) => data.buffer))
}
