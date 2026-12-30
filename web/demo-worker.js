// Synthesises the demo loops away from the page, which would otherwise freeze for two seconds.
import { demoLoop, instantiate } from './wasm.js'

onmessage = ({ data: { wasm, count, bpm, rate } }) => {
  const x = instantiate(new WebAssembly.Module(wasm))
  const loops = Array.from({ length: count }, (_, index) => demoLoop(x, index, bpm, rate))
  postMessage(loops, loops.flat().map((data) => data.buffer))
}
