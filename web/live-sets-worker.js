// Reads Live sets away from the page, so that a huge or damaged one cannot hold it up. It stays for many sets.
import { createSummary } from './live-sets.js'
import { instantiate } from './wasm.js'
import { fetchPart } from './late.js'

let summary

onmessage = async ({ data: { file, plugins } }) => {
  try {
    if (!summary) {
      const response = await fetchPart(new URL('./app.wasm', import.meta.url))
      if (!response.ok) throw Error(`app.wasm could not be loaded (${response.status})`)
      const module = await WebAssembly.compile(await response.arrayBuffer())
      summary = createSummary(() => instantiate(module))
    }
    postMessage({ summary: await summary(file, plugins) })
  } catch (error) {
    postMessage({ why: error.message })
  }
}
