// The page runs this before `main.js`, whose many scripts take longer to come: the app is compiled meanwhile.

const LOST = 'the connection was lost, or the server did not answer.'

/** Shows how much of the app has come, while it comes. The build puts its size in the page, because servers tell the packed one. */
function counted(response) {
  const link = document.querySelector('link[href="app.wasm"]')
  const size = Number(link?.dataset.bytes)
  // On later visits the file comes from this computer. The browser then also has the compiled app, if it gets this very answer.
  if (!size || !response.body || navigator.serviceWorker?.controller) return response
  const packed = Number(response.headers.get('Content-Length'))
  const all = packed ? ` of ${(packed / 1e6).toFixed(1)} MB` : ''
  let come = 0
  const body = response.body.pipeThrough(new TransformStream({
    transform(piece, next) {
      come += piece.length
      const part = Math.min(1, come / size)
      const amount = document.getElementById('opening-amount')
      if (amount) amount.textContent = part < 1 ? `${Math.floor(100 * part)}%${all}` : ''
      next.enqueue(piece)
    },
  }))
  return new Response(body, response)
}

/** Compiles while the file still comes, where the server says what it is. */
async function compile(path) {
  const response = counted(await fetch(path))
  if (!response.ok) throw Error(`${path}: HTTP ${response.status}`)
  if (/^application\/wasm\b/.test(response.headers.get('Content-Type') ?? '')) return WebAssembly.compileStreaming(response)
  return WebAssembly.compile(await response.arrayBuffer())
}

/** The app, ready to be started. */
export const appModule = compile('./app.wasm').catch((cause) => {
  throw cause instanceof WebAssembly.CompileError ? cause : Error(LOST, { cause })
})
// Whoever starts the app reports the failure.
appModule.catch(() => {})
