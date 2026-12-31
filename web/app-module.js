// The page runs this before `main.js`, whose many scripts take longer to come: the app is compiled meanwhile.

/** Compiles while the file still comes, where the server says what it is. */
async function compile(path) {
  const response = await fetch(path)
  if (!response.ok) throw Error(`${path}: HTTP ${response.status}`)
  if (/^application\/wasm\b/.test(response.headers.get('Content-Type') ?? '')) return WebAssembly.compileStreaming(response)
  return WebAssembly.compile(await response.arrayBuffer())
}

/** The app, ready to be started. */
export const appModule = compile('./app.wasm')
// Whoever starts the app reports the failure.
appModule.catch(() => {})
