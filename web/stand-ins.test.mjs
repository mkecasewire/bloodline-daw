// Run after `node tools/build.mjs`: node --test web/stand-ins.test.mjs
// Plays what stands in for an instrument that an imported project has and we have not, and measures it before the fader.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { measureAudio, renderMix } from './wav.js'
import { LIMITS, list, loudness, openPlayer, parts } from '../tools/sound_levels.mjs'

const RATE = 48000
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [app, engine] = await Promise.all([wasm('app'), wasm('engine')])
const text = (s) => new TextEncoder().encode(s)

// The chords and the melody by which tools/sound_levels.mjs measures keys, at strength 100. A beat is half a second and has 48 ticks.
const TUNE = [...[60, 63, 67].map((key) => [0, 0.7, key]), [0.8, 0.4, 72], ...[58, 62, 65].map((key) => [1.2, 1.2, key])]
const pattern = `<pattern type="1" pos="0" len="384">${TUNE.map(([at, length, key]) => `<note pos="${Math.round(at * 96)}" len="${Math.round(length * 96)}" key="${key}" vol="79"/>`).join('')}</pattern>`
const project = (instrument) => `<!DOCTYPE lmms-project><lmms-project type="song"><head timesig_numerator="4"><bpm value="120"/></head><song><trackcontainer><track type="0" name="Keys"><instrumenttrack vol="50">${instrument}</instrumenttrack>${pattern}</track></trackcontainer></song></lmms-project>`

/** Clicks the control with this name. */
function click(x, h, name) {
  let now = 0n
  const step = (kind = 0, a = 0, b = 0) => lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(h, now += 1_000_000_000n, kind, 0, a, b, ptr, length))
  step()
  const [names, cells] = [x.blood_alloc(65536, 16) >>> 0, x.blood_alloc(500 * STRIDE.control, 16) >>> 0]
  x.read_surface_names(h, names, 65536)
  const count = x.read_surface_controls(h, cells, 500)
  const view = new DataView(x.memory.buffer)
  const label = (at) => new TextDecoder().decode(new Uint8Array(x.memory.buffer, names + view.getUint32(at + A11Y.labelAt, true), view.getUint32(at + A11Y.labelLen, true)))
  const at = Array.from({ length: count }, (_, i) => cells + i * STRIDE.control).findLast((one) => label(one) === name)
  assert(at, `no control ${name}`)
  const [left, top, w, tall] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
  for (const kind of [3, 4, 5]) step(kind, (left + w / 2) * 16, (top + tall / 2) * 16)
  step()
}

async function standIn(instrument) {
  const x = instantiate(app)
  const h = x.open_surface(1440, 900, 0)
  const json = (name) => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x[name](h, ptr, length))))
  assert(lend(x, [text('Song'), text(project(instrument))], (...s) => x.app_lmms_open(h, ...s)))
  click(x, h, 'Import')
  assert(lend(x, [new Uint32Array(0)], (...s) => x.app_lmms_build(h, ...s)))
  const song = json('app_save')
  const [track] = song.project.tracks
  const fader = track.gain
  track.gain = 1
  assert(lend(x, [text(JSON.stringify(song))], (...s) => x.app_load(h, ...s)))
  const player = new Engine(engine, RATE)
  const { blocks, frames, peak } = await renderMix(player, pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length)), RATE, { maxFrames: 4 * RATE })
  return { fader, lufs: measureAudio({ blocks, frames, peak }, RATE).lufs }
}

test('what stands in is as loud as a usual instrument, and the fader is as the project had it', async () => {
  for (const [name, instrument] of Object.entries({
    'a VST plugin': '<instrument name="vestige"><vestige/></instrument>',
    'a square wave': '<instrument name="freeboy"><freeboy/></instrument>',
    'two saws': '<instrument name="tripleoscillator"><tripleoscillator vol0="33" vol1="33" vol2="0" wavetype0="2" wavetype1="2"/></instrument>',
    'wavetables': '<instrument name="bitinvader"><bitinvader/></instrument>',
    'a sound by name': '<instrument name="organic"><organic/></instrument>',
  })) {
    const { fader, lufs } = await standIn(instrument)
    console.log(name, lufs)
    assert.equal(fader, 0.5, name)
    assert(Math.abs(lufs + 18) <= 2, `${name}: ${lufs.toFixed(1)} LUFS`)
  }
})

// These play recordings, and the drum machines have the level of the kits.
const WITHOUT = [102, 103, 110, 114, 118, 149]

test('every kind of instrument that stands in has a level in `stand_in_params`', async () => {
  const play = openPlayer()
  const off = []
  for (const sound of list().stand_ins) {
    if (WITHOUT.includes(sound.kind)) continue
    const lufs = loudness(await play(sound, parts('Keys').phrase, { most: 4 }))
    console.log(sound.instrument, lufs.toFixed(1))
    if (!(Math.abs(lufs - LIMITS.level) <= LIMITS.around)) off.push(`${sound.instrument}: ${lufs.toFixed(1)} LUFS`)
  }
  assert.deepEqual(off, [])
})
