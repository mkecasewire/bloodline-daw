// Phrases with a made-up clock, and the drums of lab.wasm. Run after `node tools/build.mjs`: node --test web/phrases.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderPart } from './lab.js'
import { createPhrasePlayer } from './phrases.js'
import { instantiate } from './wasm.js'

const phrase = { track: 3, bpm: 120, beats: 8, notes: [
  { start: 0, length: 1, pitch: 60, velocity: 0.75 }, { start: 1, length: 1, pitch: 60, velocity: 0.5 }, { start: 6, length: 2, pitch: 64, velocity: 0.75 },
] }

function rig(beat = 0) {
  const played = []
  const times = []
  const clock = { now: 0, due: null }
  const player = createPhrasePlayer({
    play: (track, pitch, velocity, on) => played.push(`${clock.now} ${track} ${pitch} ${on ? velocity : 'off'}`),
    beat: () => beat,
    now: () => clock.now,
    later(run, ms) { clock.due = { run, at: clock.now + ms }; return clock.due },
    cancel(timer) { if (clock.due === timer) clock.due = null },
  })
  /** Lets the time pass, or skips what lies before `ms` as in a page in the background. */
  function until(ms, asleep = false) {
    while (clock.due && clock.due.at <= ms) {
      const { run, at } = clock.due
      clock.due = null
      clock.now = asleep ? ms : Math.max(at, clock.now)
      run()
    }
    clock.now = ms
  }
  return { player, clock, played, times, until, start: () => player.start(phrase, (s) => times.push(s)) }
}

test('a phrase plays in time and round and round, and stopping ends what is held', () => {
  const { player, played, times, until, start } = rig()
  start()
  until(4100)
  // Beats of half a second. The second note is struck again as the first one ends.
  assert.deepEqual(played, ['0 3 60 0.75', '500 3 60 off', '500 3 60 0.5', '1000 3 60 off', '3000 3 64 0.75', '4000 3 64 off', '4000 3 60 0.75'])
  assert.ok(times.every((s) => s >= 0 && s < 4) && times.at(-1) < 0.2)
  player.stop()
  assert.equal(played.at(-1), '4100 3 60 off')
  until(9000)
  assert.equal(played.length, 8)
})

test('it joins the playing song at its beat, and goes on from now after the page slept', () => {
  const { played, until, start } = rig(21)
  start()
  // Beat 21 of the song is beat 5 of the third round.
  until(600)
  assert.deepEqual(played, ['500 3 64 0.75'])
  until(60000, true)
  assert.deepEqual(played.slice(1), ['60000 3 64 off', '60000 3 60 0.75'])
})

test('lab.wasm plays notes on the drum machine', async () => {
  const lab = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/lab.wasm', import.meta.url))))
  const settings = { notes: [{ start: 1, length: 0.25, pitch: 39, velocity: 0.75 }], preset: 103, sound: [], beats: 8, bpm: 120, rate: 8000 }
  let step
  const work = renderPart(lab, settings)
  while (!(step = work.next()).done);
  const { channels } = step.value
  assert.equal(channels[0].length, 32000)
  // A clap at half a second.
  assert.ok(channels[0].subarray(0, 3990).every((v) => Math.abs(v) < 1e-6))
  assert.ok(channels[0].subarray(4000, 4800).some((v) => Math.abs(v) > 0.01))
})
