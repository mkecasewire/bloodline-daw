// Chrome prepares each part of a module when it first runs, which takes up to 5 ms: longer than a block of sound. It shares what it has
// prepared with every other module of the same bytes on the page, as long as one is kept. So this runs families.wasm once beside the
// audio thread, and keeps it. Other browsers prepare all of it while compiling, and lose nothing but this little work.
import { heatFamilies } from './families.js'

onmessage = async ({ data: { wasm, rate } }) => {
  try {
    self.kept = await WebAssembly.compile(wasm)
    heatFamilies(self.kept, rate)
  } finally {
    postMessage('done')
  }
}
