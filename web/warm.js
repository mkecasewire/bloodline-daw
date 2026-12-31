// The browser prepares each part of engine.wasm when it first runs. For a sampled instrument that is the block with its first
// notes, which then takes several times as long as later ones. So the audio thread plays one here before there is sound.
import { Engine } from './engine.js'

const SAMPLED = 110
const BLOCKS = 40
const KEYS = [48, 60, 67, 72]

/** Plays a clip and a few notes of a sampled instrument on an engine that is thrown away. */
export function warmUp(module, rate) {
  const engine = new Engine(module, rate)
  const wave = Float32Array.from({ length: 512 }, (_, i) => Math.sin((2 * Math.PI * i) / 64) / 8)
  engine.begin(1, 2, wave.length)
  engine.write(1, 0, [wave, wave])
  // One looped zone with a filter for all keys, as `multisample.zone_words` writes it.
  const zone = new Float64Array(38)
  for (const [at, value] of [[2, 127], [4, 127], [5, 60], [7, 100], [10, 2], [11, 256 / rate], [13, 1], [16, 2], [21, 1], [25, 1], [28, 1], [29, 5000], [36, 1]]) zone[at] = value
  const settings = [0, 1, 1, 0.5, ...Array(33).fill(0), ...zone]
  const header = [2, 120, 4, 0, 0, 0, 0, 1, 1, 1, settings.length, 1, 0, 1, 1, 1, 0, 0, 0, 0]
  const track = [1, 1, 0, 1, 0, 1]
  // Its first half fades in.
  const clip = [0, 1, 0, 0, 512 / rate, 0.1, 256 / rate, 0, 1]
  const refused = engine.plan(Float64Array.from([...header, ...track, 2, 0, 1, SAMPLED, settings.length, 1, ...settings, 1, ...clip, 0]))
  if (refused) throw Error(`The engine refused the first plan (${refused})`)
  engine.x.bl_play(engine.handle, 0)
  let peak = 0
  for (let block = 0; block < BLOCKS; block++) {
    if (block % 10 === 0) for (const key of KEYS) engine.x.bl_live(engine.handle, 1, key, 0.8, block % 20 === 0)
    engine.render(128)
    peak = Math.max(peak, ...engine.left)
  }
  return peak
}

// What the audio thread asks in each block or report. Asking for nothing changes nothing.
const OFTEN = ['bl_room_step', 'bl_warm_step', 'bl_position', 'bl_playing', 'bl_latency', 'bl_ringing', 'bl_mixes_live']
const LISTS = ['bl_launches', 'bl_switches', 'bl_cuts', 'bl_loops']
// Chrome prepares a quicker way into a function of WebAssembly after this many calls. That takes as long as twenty blocks of a small
// song and falls into the block with the last of them.
const CALLS = 1000

/** Makes these calls before there is sound, on the engine that will play: each engine has its own ways in. */
export function warmCalls({ x, handle, leftPtr, rightPtr }) {
  for (let i = 0; i < CALLS; i++) {
    // Sides of unequal length are refused at once.
    x.bl_render(handle, leftPtr, 0, rightPtr, 1)
    for (const name of OFTEN) x[name](handle)
    for (const name of LISTS) x[name](handle, 0, 0)
    x.bl_meters(handle, 0, 0)
  }
}
