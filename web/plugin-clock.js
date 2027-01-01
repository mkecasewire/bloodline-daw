// Tells plugins where the song is while its tempo or signature changes. See "The clock" in docs/design/companion.md.
import { changesAt } from './wasm.js'

/** The first of four numbers among the settings of a plugin: tempo, beat, the beat its bar began on, and beats in a bar. */
export const CLOCK = 2 ** 31 + 2 ** 16

/** A signature as a plan has it: `count` notes of `value` in a bar, which lasts `beats` quarter notes. See "Render plan". */
export function signatureOf(word) {
  const [count, value] = [word % 256, Math.floor(word / 256) % 32 || 4]
  return { count, value, beats: (count * 4) / value }
}

/**
 * Beats in a bar as plugins hear them. A companion without `shortBars` takes no bar below one beat, so for it several of 3/16
 * count as one.
 */
export function toldBeats(word, shortBars = false) {
  const { beats } = signatureOf(word)
  return shortBars ? beats : beats * Math.ceil(1 / beats)
}

/** Whether a plan has a bar shorter than a beat anywhere. */
export const hasShortBars = (plan) => toldBeats(plan[2], true) < 1 || !!clockOf(plan, true)?.bars.some(({ beats }) => beats < 1)

// While the tempo glides, plugins hear of it this often.
const STEP = 512

/** The tempo changes and signatures of a plan, or undefined if it has none. The first ones then say it all. `shortBars` is as for `toldBeats`. */
export function clockOf(plan, shortBars) {
  // A tuning may still follow where the changes would begin.
  if (plan[14] <= 1) return
  const at = changesAt(plan)
  const paces = [{ beat: 0, second: 0, bpm: plan[1], rise: 0 }]
  const bars = [{ beat: 0, second: 0, beats: toldBeats(plan[2], shortBars) }]
  const [tempos, signatures] = plan.subarray(at, at + 2)
  for (let i = 0; i < tempos; i++) {
    const [beat, bpm, ramp] = plan.subarray(at + 2 + i * 3)
    const last = paces.at(-1)
    if (ramp) last.rise = (bpm - last.bpm) / (beat - last.beat)
    paces.push({ beat, second: secondOf(last, beat), bpm, rise: 0 })
  }
  for (let i = 0; i < signatures; i++) {
    const [beat, sign] = plan.subarray(at + 2 + tempos * 3 + i * 2)
    bars.push({ beat, second: secondOf(paces.findLast((pace) => pace.beat <= beat), beat), beats: toldBeats(sign, shortBars) })
  }
  return { paces, bars }
}

// As in engine/tempo.blood.
const secondOf = ({ beat: from, second, bpm, rise }, beat) => second + (rise ? (60 / rise) * Math.log1p((rise * (beat - from)) / bpm) : ((beat - from) * 60) / bpm)
const beatOf = ({ beat, second, bpm, rise }, now) => beat + (rise ? (bpm / rise) * Math.expm1((rise * (now - second)) / 60) : ((now - second) * bpm) / 60)

/** The first whole beat at or after this many seconds, including across a tempo change. */
export function nextBeat(paces, seconds) {
  const here = paces.findLast(pace => pace.second <= seconds)
  const beat = Math.ceil(beatOf(here, seconds))
  return secondOf(paces.findLast(pace => pace.beat <= beat), beat)
}

/** The rows for `frames` from frame `at` of the song on, as moves of a plugin. They go after all others. */
export function clockIn(clock, at, frames, rate) {
  if (!clock) return []
  const first = ({ second }) => Math.round(second * rate)
  const places = new Set([at])
  for (const change of [...clock.paces, ...clock.bars]) if (first(change) > at && first(change) < at + frames) places.add(first(change))
  const paceAt = (frame) => clock.paces.findLast((pace) => first(pace) <= frame) ?? clock.paces[0]
  for (let frame = (Math.floor(at / STEP) + 1) * STEP; frame < at + frames; frame += STEP) if (paceAt(frame).rise) places.add(frame)
  const rows = [[], [], [], []]
  for (const frame of [...places].sort((a, b) => a - b)) {
    const pace = paceAt(frame)
    const signature = clock.bars.findLast((one) => first(one) <= frame) ?? clock.bars[0]
    const beat = Math.max(pace.beat, signature.beat, beatOf(pace, frame / rate))
    const bar = signature.beat + Math.floor((beat - signature.beat) / signature.beats) * signature.beats
    const values = [pace.bpm + pace.rise * (beat - pace.beat), beat, bar, signature.beats]
    for (const [i, value] of values.entries()) rows[i].push({ at: frame - at, setting: CLOCK + i, value })
  }
  return rows.flat()
}
