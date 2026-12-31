// Renders the sound of templates away from the page. It stays, so that the engine is compiled once.
import { Engine } from './engine.js'
import { pieces } from './template-sound.js'
import { breathe } from './wasm.js'

let module
let turn = 0

onmessage = async ({ data }) => {
  turn = data.turn
  if (data.wasm) module = new WebAssembly.Module(data.wasm)
  if (!data.song) return
  const { rate } = data
  try {
    for (const piece of pieces(new Engine(module, rate), data.song, rate)) {
      if (data.turn !== turn) return
      postMessage({ turn: data.turn, piece, rate }, piece.map((part) => part.buffer))
      await breathe()
    }
    postMessage({ turn: data.turn })
  } catch (error) {
    postMessage({ turn: data.turn, error: error.message })
  }
}
