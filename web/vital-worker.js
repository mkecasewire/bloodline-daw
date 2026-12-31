// Reads one batch of sounds made for Vital.
import { readVital } from './vital.js'
import { instantiate } from './wasm.js'
import { fetchPart } from './late.js'

onmessage = async ({ data: { files } }) => {
  const response = await fetchPart(new URL('./app.wasm', import.meta.url))
  if (!response.ok) throw Error(`app.wasm could not be loaded (${response.status})`)
  const module = await WebAssembly.compile(await response.arrayBuffer())
  const read = await readVital(files, () => instantiate(module))
  postMessage(read, [read.waves.buffer])
}
