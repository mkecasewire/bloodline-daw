// Renders one stem after another for `web/stem-pool.js`, on a core of its own.
import { createRenderer } from './stems.js'
import { rest } from './wasm.js'

// Pieces of a file on their way to the ZIP. The next one waits, so that a slow disk does not fill the memory.
const AHEAD = 4

let renderer
let ahead = 0
let written = null
const asked = new Map()

const sample = (id) => new Promise((resolve) => {
  asked.set(id, resolve)
  globalThis.postMessage({ type: 'need', id })
})

async function put(piece, at) {
  // The renderer uses its piece again.
  const data = piece.slice()
  while (ahead >= AHEAD) await new Promise((resolve) => (written = resolve))
  ahead++
  globalThis.postMessage({ type: 'piece', at, data }, [data.buffer])
}

const report = (part) => globalThis.postMessage({ type: 'part', part })

globalThis.onmessage = async ({ data }) => {
  if (data.type === 'sample') {
    asked.get(data.id)?.(data.sample)
    asked.delete(data.id)
  } else if (data.type === 'written') {
    ahead--
    written?.()
  } else if (data.type === 'playing') {
    rest(data.playing)
  } else {
    try {
      renderer ??= createRenderer({ ...data.song, sample, lean: true })
      const { stem } = data
      const value = data.type === 'scan' ? await renderer.scan(stem, report)
        : data.type === 'encode' ? await renderer.encode(stem, data.as, report) : await renderer.write(stem, data.as, report, put)
      globalThis.postMessage({ type: 'done', value })
    } catch (error) {
      globalThis.postMessage({ type: 'failed', message: String(error?.message ?? error) })
    }
  }
}
