// Run after `node tools/build.mjs engine`: node --test web/song-versions.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { exportVersions, versionSettings } from './song-versions.js'
import { exportFiles } from './wav.js'

const RATE = 48000
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const wave = (seconds, step) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.8 * Math.sin(i * step))
const samples = new Map([[1, { rate: RATE, channels: [wave(3, 0.01)] }], [2, { rate: RATE, channels: [wave(2, 0.023)] }]])
// Music for three seconds on one track, and a voice from 1 s to 3 s on another, which goes through a delay.
const plan = (music, voice) => Float64Array.from([
  2, 120, 4, 1, 1, 0, 8, 1, 2, 1, 6, 0, 0, 1, 1, 2, 0, 0, 0, 0,
  1, 0.9, -0.3, music, 0, 2, 2, 0.8, 0.2, voice, 0, 2, 1000, 1, 0, 3, 6, 0, 0.25, 40, 20, 20000, 0, 50,
  0, 1, 0, 0, 3, 1, 0, 0, 1, 1, 2, 1, 0, 2, 1, 0, 0, 1, 0, 0,
])
const PLANS = { Complete: plan(1, 1), Instrumental: plan(1, 0), 'Voices only': plan(0, 1), Chorus: plan(1, 1) }

/** A page with these versions. `did` has what happened. */
function page(names, more = {}) {
  const did = { shown: [], done: 0, renders: [], files: null, name: '', note: '' }
  const versions = names.map((name) => ({ name, start_s: name === 'Chorus' ? 1 : 0, end_s: name === 'Chorus' ? 2 : 0, film: name === 'Sing-along' ? 'aac' : '' }))
  const host = {
    text: JSON.stringify({ turn: 1, title: 'Rain', versions, words: [] }),
    job: () => host.text,
    show: (place) => (did.shown.push(place), true),
    done: () => { did.done++; host.text = '' },
    plan: async () => PLANS[names[did.shown.at(-1) - 1]],
    async render(plan, settings) {
      did.renders.push(settings)
      const answer = await exportFiles({ module, plan, samples, projectRate: RATE, settings })
      return { ...answer, peak: answer.loudest, frames: answer.longest, files: answer.files.map((file) => ({ ...file, extension: 'wav', blob: file })) }
    },
    progress() {},
    zip: async (files) => files,
    download: (files, name) => Object.assign(did, { files, name }),
    finished: (_, __, note) => { did.note = note },
    ...more,
  }
  return { host, did }
}
const floats = ({ blob }) => {
  const file = Buffer.concat(blob.parts)
  const at = file.indexOf('data')
  return new Float32Array(file.buffer.slice(file.byteOffset + at + 8, file.byteOffset + at + 8 + file.readUInt32LE(at + 4)))
}

test('instrumental and voices together are the complete song, all equally long and from the same start', async () => {
  const { host, did } = page(['Instrumental', 'Complete', 'Voices only'])
  await exportVersions(host, { format: 'wav', bits: 32 })
  assert.deepEqual(did.files.map(({ name }) => name), ['Rain (Instrumental).wav', 'Rain (Complete).wav', 'Rain (Voices only).wav'])
  const [music, whole, voice] = did.files.map(floats)
  // The echo of the voice makes the song longer than its clips, and the instrumental waits for it.
  assert.ok(whole.length > 2 * 3.5 * RATE && music.length === whole.length && voice.length === whole.length)
  let off = 0, loud = 0
  for (let i = 0; i < whole.length; i++) {
    off = Math.max(off, Math.abs(music[i] + voice[i] - whole[i]))
    loud = Math.max(loud, Math.abs(voice[i]))
  }
  assert.ok(loud > 0.3 && off < 1e-6, `off by ${off}`)
  assert.equal(did.done, 1)
})

test('all versions are turned down by the same amount', async () => {
  const { host, did } = page(['Instrumental', 'Complete'])
  await exportVersions(host, { format: 'wav', bits: 24, normalize: true, target_db: -1 })
  // The instrumental was made again once the complete song turned out louder.
  assert.deepEqual(did.shown, [1, 2, 1])
  assert.equal(did.renders.at(-1).least_peak > 1, true)
})

test('names follow one pattern, a part has its own range, and one version alone needs no ZIP', async () => {
  const chorus = versionSettings({ name: 'x', range: 'loop', also: ['flac'], goal: 'mono', stems: true }, 'Rain', { name: 'Chorus', start_s: 1, end_s: 2, film: '' }, { peak: 0.5, frames: 9 })
  assert.deepEqual([chorus.name, chorus.range, chorus.start_s, chorus.end_s, chorus.stems, chorus.goal, chorus.least_frames], ['Rain (Chorus)', 'selection', 1, 2, false, '', 0])
  const { host, did } = page(['Chorus'])
  await exportVersions(host, { format: 'wav', bits: 32 })
  assert.equal(did.name, 'Rain (Chorus).wav')
  assert.equal(floats({ blob: did.files }).length, 2 * RATE)
})

test('the song gets its mutes back after a failure and after Stop, and nothing is written', async () => {
  const broken = page(['Complete'], { render: async () => { throw Error('No room') } })
  await assert.rejects(exportVersions(broken.host, {}), /No room/)
  const left = page(['Complete', 'Instrumental'])
  left.host.plan = async () => ((left.host.text = ''), PLANS.Complete)
  await assert.rejects(exportVersions(left.host, {}), { name: 'AbortError' })
  for (const { did } of [broken, left]) assert.deepEqual([did.done, did.files], [1, null])
})

test('the other files come even if the browser cannot make the video', async () => {
  const { host, did } = page(['Complete', 'Sing-along'], {
    render: async () => ({ peak: 0.5, frames: 10, seconds: 1, files: [{ blob: 'sound', extension: 'wav' }] }),
    film: async () => { throw Error('This browser cannot make the video.') },
  })
  await exportVersions(host, { bits: 24 })
  assert.equal(did.name, 'Rain (Complete).wav')
  assert.match(did.note, /cannot make the video/)
})
