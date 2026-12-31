// Captures of amps for the effect Amp capture: hands a `.nam` file to the app, which reads it, and keeps the numbers it makes of it.
import { lend, pull } from './wasm.js'
import { TABLE_RATE } from './own-table.js'

// `MAX_FILE` in captures/read.blood.
const LARGEST = 8 * 2 ** 20

/** `ui()` is the app, `pick()` resolves to a file or null, `keep(id, sample)` stores a recording, `report(text)` tells what went wrong. */
export function createAmpCaptures({ ui, pick, keep, report }) {
  async function open(file) {
    // Checked before the file is read into memory.
    if (file.size > LARGEST) return report(`${file.name} is too large for a capture of an amp.`)
    let data
    try {
      data = new Uint8Array(await file.arrayBuffer())
    } catch (error) {
      return report(`${file.name} could not be opened: ${error.message}`)
    }
    const { exports: x, handle } = ui()
    const name = new TextEncoder().encode(file.name.replace(/\.nam$/i, '') || file.name)
    lend(x, [name, data], (ptr, n, bytes, size) => x.app_capture_open(handle, ptr, n, bytes, size))
    ui().wake()
  }

  return {
    open,

    /** Does what the app asks for: 0 for a file, a sample for keeping the capture that was just made. */
    async perform(id) {
      if (!id) {
        const file = await pick()
        return file ? open(file) : undefined
      }
      const { exports: x, handle } = ui()
      const words = pull(x, Float32Array, (ptr, n) => x.app_capture_made(handle, id, ptr, n))
      if (words.length) await keep(id, { rate: TABLE_RATE, channels: [words] })
    },

    /** Whether this drop is a single capture over the panel of the effect. Call it before the event ends. */
    takes(files, [px, py]) {
      const { exports: x, handle } = ui()
      return files.length === 1 && /\.nam$/i.test(files[0].name) && !!x.app_capture_over(handle, px, py)
    },
  }
}
