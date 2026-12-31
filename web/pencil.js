// The samples that the panel "Draw the wave…" shows.
import { lend, pull } from './wasm.js'

const want = ({ exports: x, handle }) => pull(x, Float64Array, (ptr, n) => x.app_pencil_want(handle, ptr, n))

/** Hands the app the samples it asks for, or leaves it alone if it needs others, or none, by the time they are there. */
export async function givePencil(ui, store) {
  const [id] = want(ui)
  if (!id) return
  const audio = await store.sample(id)
  const [now, first, count] = want(ui)
  if (now !== id) return
  if (!audio) throw Error('The clip audio is missing')
  const [left, right = new Float32Array(0)] = audio.channels.map((data) => data.subarray(first, first + count))
  const { exports: x, handle } = ui
  if (!lend(x, [left, right], (l, n, r, m) => x.app_pencil_wave(handle, id, first, l, n, r, m))) throw Error('The clip audio could not be read')
  ui.wake()
}
