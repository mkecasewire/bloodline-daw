// Makes built-in sounds away from the page. It stays, so that the engine is compiled once.
import { renderBuiltin } from './builtin.js'
import { instantiate } from './wasm.js'

let engine

onmessage = ({ data: { wasm, request, rate } }) => {
  try {
    if (wasm) engine = instantiate(new WebAssembly.Module(wasm))
    const sample = renderBuiltin(engine, request, rate)
    postMessage({ sample }, sample.channels.map((data) => data.buffer))
  } catch (error) {
    postMessage({ error: error.message })
  }
}
