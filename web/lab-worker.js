// Makes the audio of one part away from the page. The page stops it by ending the worker.
import { renderPart } from './lab.js'
import { instantiate } from './wasm.js'

onmessage = ({ data: { wasm, settings } }) => {
  try {
    const work = renderPart(instantiate(new WebAssembly.Module(wasm)), settings)
    let step
    while (!(step = work.next()).done) postMessage({ progress: step.value })
    postMessage({ result: step.value }, step.value.channels.map((data) => data.buffer))
  } catch (error) {
    postMessage({ error: error.message })
  }
}
