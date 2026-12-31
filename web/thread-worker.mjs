// `Worker` for tests of modules that run `master-worker.js` or `match-worker.js`.
import { Worker as Thread } from 'node:worker_threads'

// Runs the browser worker in its own thread, with real transfers and the built modules.
const adapter = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  import { readFile } from 'node:fs/promises'
  globalThis.fetch = async (url) => {
    const name = /\\/(engine|master|reference)\\.wasm$/.exec(url.href)[0]
    return new Response(await readFile(new URL('../dist' + name, workerData)))
  }
  globalThis.postMessage = (data, transfers) => parentPort.postMessage(data, transfers)
  await import(workerData)
  parentPort.on('message', (data) => globalThis.onmessage({ data }))
`))

/** The workers that nobody has ended yet. */
export const active = new Set()
globalThis.Worker = class extends Thread {
  constructor(url) {
    super(adapter, { workerData: url.href })
    active.add(this)
    this.on('message', (data) => this.onmessage?.({ data }))
    this.on('error', (error) => this.onerror?.(error))
  }
  terminate() {
    active.delete(this)
    return super.terminate()
  }
}
