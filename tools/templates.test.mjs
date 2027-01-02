// Plays every template with the built app and engine. Run node tools/build.mjs first.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { openWindow } from '../web/blood-ui/window.js'
import { Engine } from '../web/engine.js'
import { familyTracks, usesFamilies } from '../web/families.js'
import { mainParts } from './main_parts.mjs'
import { chunks, lend, pull } from '../web/wasm.js'
import { measureAudio, renderMix } from '../web/wav.js'

const read = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const RATE = 44100
const engineModule = await WebAssembly.compile(await read('engine'))

/** A new song that the host filled with a template. That the buttons ask for it is tested in app/. */
async function start(which) {
  const ui = await openWindow(await read('app'), 1280, 720, false)
  ui.step(20)
  assert.ok(ui.exports.app_template(ui.handle, which))
  return ui
}

const planOf = ({ exports: x, handle }) => pull(x, Float64Array, (p, n) => x.app_plan(handle, 0, p, n))
const save = ({ exports: x, handle }) => new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n)))
const load = ({ exports: x, handle }, json) => lend(x, [new TextEncoder().encode(json)], (p, n) => x.app_load(handle, p, n))

const TEMPLATES = [
  ['Beat', 2, true], ['Song', 7, true], ['Voice', 1, false], ['Loops', 6, false], ['House', 12, true], ['Techno', 12, true],
  ['Trap', 11, true], ['Drum and bass', 11, true], ['Lo-fi', 7, true], ['Ambient', 9, true], ['Band', 8, true], ['Podcast', 8, true],
  ['Film', 15, true], ['Synth pop', 12, true], ['Band session', 12, true], ['Rainy lo-fi', 9, true], ['Live techno', 10, true], ['Interview', 10, true],
  ['Jazz quartet', 6, true], ['Small orchestra', 7, true],
]
// The loudness of those that play, in LUFS. They are heard one after the other in the list.
const loudness = new Map()

for (const [i, [name, tracks, sounds]] of TEMPLATES.entries()) {
  test(`the ${name} template plays below full scale`, async () => {
    const ui = await start(i + 1)
    const plan = planOf(ui)
    const { project } = JSON.parse(save(ui))
    ui.close()
    assert.equal(plan[8], tracks)
    const engine = new Engine(engineModule, RATE)
    const ensemble = name === 'Jazz quartet' || name === 'Small orchestra'
    if (ensemble) {
      assert.ok(usesFamilies(plan))
      engine.join(await WebAssembly.compile(await read('families')))
    }
    if (!sounds) {
      // Nothing to hear yet, but the engine takes the song with its effects and stays silent.
      assert.equal(engine.plan(plan), 0)
      engine.x.bl_play(engine.handle, 0)
      engine.render(4096)
      assert.ok(engine.left.every((v) => v === 0))
      return
    }
    const mix = await renderMix(engine, plan, RATE)
    assert.ok(mix.blocks.every((block) => block.every((data) => data.every(Number.isFinite))))
    assert.ok(mix.peak > 0.25 && mix.peak < 0.9, `peak ${mix.peak}`)
    assert.ok(mix.frames > 20 * RATE)
    // The highest levels of the main track and then of every track, left and right.
    const levels = engine.meters()
    for (const [k, track] of project.tracks.entries()) {
      if (track.instrument) assert.ok(Math.max(levels[2 + 2 * k], levels[3 + 2 * k]) > 0.003, `${track.name} is silent`)
    }
    if (ensemble) {
      const bars = new Set()
      const frames = 4 * RATE * 60 / plan[1]
      let at = 0
      for (const [left, right] of mix.blocks) {
        for (let j = 0; j < left.length; j++, at++) {
          if (Math.abs(left[j]) + Math.abs(right[j]) > 0.001) bars.add(Math.floor(at / frames))
        }
      }
      for (let bar = 0; bar < 16; bar++) assert.ok(bars.has(bar), `bar ${bar + 1} is silent`)
    }
    loudness.set(name, measureAudio(mix, RATE).lufs)
  })
}

test('an offline ensemble keeps its instruments when saved and plays once they arrive', async () => {
  const { newSong } = mainParts(['newSong'], { emptySong: start })
  const ui = await newSong(19, () => true)
  try {
    const saved = save(ui)
    assert.ok(load(ui, saved))
    const plan = planOf(ui)
    assert.ok(usesFamilies(plan))
    const engine = new Engine(engineModule, RATE)
    assert.equal(engine.plan(plan, true), 0)
    assert.ok(save(ui) === saved, 'the saved song must be identical without the instruments')
    engine.join(await WebAssembly.compile(await read('families')))
    await renderMix(engine, plan, RATE, { startSec: 0, endSec: 2, ringOut: false })
    const levels = engine.meters()
    const ids = familyTracks(plan)
    assert.ok(JSON.parse(saved).project.tracks.some(({ id }, k) =>
      ids.includes(id) && Math.max(levels[2 + 2 * k], levels[3 + 2 * k]) > 0.003))
  } finally {
    ui.close()
  }
})

test('the templates are about as loud as each other', () => {
  const all = [...loudness.values()]
  assert.ok(Math.max(...all) - Math.min(...all) < 4, [...loudness].map(([name, lufs]) => `${name} ${lufs.toFixed(1)}`).join(', '))
})

// Something like speech: a buzz of 120 Hz through three resonances, in syllables, with a pause after each six.
function speech(seconds, level) {
  const out = new Float32Array(seconds * RATE)
  const states = [[500, 80], [1500, 120], [2500, 160]].map(([freq, width]) => {
    const r = Math.exp((-Math.PI * width) / RATE)
    return { a: 2 * r * Math.cos((2 * Math.PI * freq) / RATE), b: -r * r, g: 1 - r, y: 0, z: 0 }
  })
  let sum = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    const buzz = 2 * ((120 * t) % 1) - 1
    const place = (4 * t) % 8
    const loud = place < 6 ? Math.max(0, Math.sin(Math.PI * (place % 1))) : 0
    for (const s of states) {
      const y = s.g * buzz * loud + s.a * s.y + s.b * s.z
      s.z = s.y
      s.y = y
      out[i] += y
    }
    sum += out[i] ** 2
  }
  const gain = level / Math.sqrt(sum / out.length)
  return out.map((v) => v * gain)
}

for (const [name, which, speaker, group] of [['podcast', 12, 'Host', 'Voices'], ['interview', 18, 'You', 'Voices']]) test(`a voice in the ${name} is as loud as podcasts are, and the music makes room for it`, async () => {
  const ui = await start(which)
  const x = ui.exports
  // Recorded with some room: an average of -26 dBFS, and peaks at -13.
  const voice = speech(30, 0.05)
  const name = new TextEncoder().encode('Voice')
  const id = lend(x, [name], (p, n) => x.app_import_begin(ui.handle, p, n, RATE, 1, voice.length))
  for (const { parts } of chunks([voice])) lend(x, [parts[0], parts[0]], (...slices) => x.app_import_feed(ui.handle, id, ...slices))
  const song = JSON.parse(save(ui))
  const { project } = song
  const track = (called) => project.tracks.find((t) => t.name === called)
  const others = project.clips
  const level = track(group).gain
  const clip = {
    ...others[0], id: project.next_id++, track: track(speaker).id, sample: id, name: 'Voice', start: 0, offset: 0, dur: 30, tempo: 0,
  }
  async function render({ music = true, talk = true }) {
    project.clips = [...(music ? others : []), ...(talk ? [clip] : [])]
    // The music follows the voices before the volume of their group, so it goes down under a voice that is not heard.
    track(group).gain = talk === 'silently' ? 0 : level
    assert.ok(load(ui, JSON.stringify(song)))
    const engine = new Engine(engineModule, RATE)
    if (talk) {
      assert.ok(engine.begin(id, 1, voice.length))
      for (const { at, parts } of chunks([voice])) assert.ok(engine.write(id, at, parts))
    }
    return measureAudio(await renderMix(engine, planOf(ui), RATE, { startSec: 1, endSec: 25 }), RATE)
  }
  const alone = await render({ music: false })
  assert.ok(alone.lufs > -18 && alone.lufs < -14, `the voice has ${alone.lufs} LUFS`)
  const music = await render({ talk: false })
  const both = await render({})
  assert.ok(both.peak < 0.9, `peak ${both.peak}`)
  const under = await render({ talk: 'silently' })
  assert.ok(music.lufs - under.lufs > 8, `the music goes from ${music.lufs} to ${under.lufs} LUFS`)
  assert.ok(alone.lufs - under.lufs > 10, `the music lies ${alone.lufs - under.lufs} dB below the voice`)
  ui.close()
})
