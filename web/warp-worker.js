// Converts the audio of an imported Live set away from the page, which would otherwise freeze for seconds.
import { instantiate, warp } from './wasm.js'

onmessage = ({ data: { wasm, source, sample } }) => {
  const channels = warp(instantiate(new WebAssembly.Module(wasm)), source, sample)
  postMessage(channels, channels.map((data) => data.buffer))
}
