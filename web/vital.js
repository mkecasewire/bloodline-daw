// Sounds made for the synth Vital: read away from the page, since a file with many drawn waves is large.
import { lend, pull } from './wasm.js'

/** The most sounds at once, as in app/vital.blood. */
export const MAX_SOUNDS = 32
const MAX_BYTES = 64 * 2 ** 20
// After a file of this size the module is made anew: its memory never shrinks.
const BIG = 8 * 2 ** 20
// What is said of a sound and its two tables of 65 waves nearly always fits.
const GUESS = 1_200_000

const nameOf = (file) => file.name.replace(/\.vital$/i, '') || file.name
const refused = (file, reason) => ({ name: nameOf(file).slice(0, 60).toWellFormed(), params: [], came: '', left_out: [`this sound: ${reason}`] })

/** What `app_vital_read` says of each file, in order, and the `waves` of all their tables. `make` returns the exports of a new app.wasm. */
export async function readVital(files, make) {
  const sounds = []
  const tables = []
  let x
  for (const file of files) {
    try {
      if (file.size > MAX_BYTES) {
        sounds.push(refused(file, 'the file is larger than 64 MB'))
        continue
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      x ??= make()
      const said = lend(x, [new TextEncoder().encode(nameOf(file)), bytes], (...slices) => pull(x, Uint8Array, (ptr, size) => x.app_vital_read(...slices, ptr, size), GUESS))
      const end = 4 + new DataView(said.buffer).getUint32(0, true)
      sounds.push(JSON.parse(new TextDecoder().decode(said.subarray(4, end))))
      tables.push(new Float32Array(said.slice(end).buffer))
      if (bytes.length > BIG) x = undefined
    } catch {
      // What a trap leaves behind cannot be trusted.
      x = undefined
      sounds.push(refused(file, 'the file cannot be read'))
    }
  }
  const waves = new Float32Array(tables.reduce((sum, t) => sum + t.length, 0))
  let at = 0
  for (const table of tables) {
    waves.set(table, at)
    at += table.length
  }
  return { sounds, waves }
}
