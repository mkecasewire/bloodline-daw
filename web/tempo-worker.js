// Recognises the tempo of imported audio away from the page.
import { instantiate, recogniseTempo } from './wasm.js'

onmessage = ({ data: { wasm, channels, rate } }) => {
  postMessage(recogniseTempo(instantiate(new WebAssembly.Module(wasm)), channels, rate))
}
