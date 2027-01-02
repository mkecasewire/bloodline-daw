// Plays one note of every built-in sound and keeps how it begins and ends, for the list of "Find a sound".
//
//   node tools/sound_pictures.mjs            writes app/sound_pictures.blood; needs node tools/build.mjs first
//
// Run it after a new sound or instrument. A sound without a picture is listed as before, only without one.
// Each sound has 24 letters, each a number from 0 to 63: ten heights of its first 0.4 seconds, ten from just before the key is let
// go to 1.8 seconds after, how bright it is, how bright its start is, how much of it is deep bass, and how much it moves while held.
import { fork } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { list, openPlayer, parts } from './sound_levels.mjs'

const RATE = 48000
const LEAD = 0.1
const HELD = 1.2
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const SIZE = 2048

const whole = (x) => Math.max(0, Math.min(63, Math.round(x)))
const db = (power) => 10 * Math.log10(Math.max(power, 1e-12))

/** The mean power from one second to another. */
function power(mono, from, to) {
  const [a, b] = [Math.round((LEAD + from) * RATE), Math.min(mono.length, Math.round((LEAD + to) * RATE))]
  let sum = 0
  for (let i = a; i < b; i++) sum += mono[i] * mono[i]
  return sum / Math.round((to - from) * RATE)
}

/** The power in each of SIZE / 2 bands of a windowed piece. */
function spectrum(mono, from) {
  const at = Math.round((LEAD + from) * RATE)
  const re = Float64Array.from({ length: SIZE }, (_, i) => (mono[at + i] ?? 0) * (1 - Math.cos(2 * Math.PI * i / SIZE)))
  const im = new Float64Array(SIZE)
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let length = 2; length <= SIZE; length *= 2) for (let i = 0; i < SIZE; i += length) for (let k = 0; k < length / 2; k++) {
    const [c, s] = [Math.cos(2 * Math.PI * k / length), -Math.sin(2 * Math.PI * k / length)]
    const [a, b] = [i + k, i + k + length / 2]
    const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c]
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y
  }
  return Float64Array.from({ length: SIZE / 2 }, (_, i) => re[i] ** 2 + im[i] ** 2)
}

/** The middle of the spectrum in octaves above 100 Hz, its power, and the share below 150 Hz. */
function tone(bands) {
  let [sum, by, low] = [0, 0, 0]
  for (let i = 1; i < bands.length; i++) {
    const hz = i * RATE / SIZE
    sum += bands[i]
    by += bands[i] * hz
    if (hz < 150) low += bands[i]
  }
  return { octaves: sum > 1e-9 ? Math.log2(Math.max(100, by / sum) / 100) : null, sum, low }
}

/** The 24 letters of a sound that was played at LEAD and let go after HELD seconds. */
export function letters(sides) {
  const mono = sides[0].map((x, i) => (x + sides[1][i]) / 2)
  const first = Array.from({ length: 10 }, (_, i) => db(power(mono, 0.04 * i, 0.04 * (i + 1))))
  const last = Array.from({ length: 10 }, (_, i) => db(power(mono, HELD - 0.2 + 0.2 * i, HELD + 0.2 * i)))
  const top = Math.max(...first, ...last, db(power(mono, 0.4, HELD)))
  if (top < -90) return '-'.repeat(24)
  const heights = [...first, ...last].map((x) => whole(63 * (1 + (x - top) / 48)))
  const held = Array.from({ length: 16 }, (_, i) => tone(spectrum(mono, 0.3 + 0.05 * i)))
  const begins = [0, 0.04, 0.08].map((at) => tone(spectrum(mono, at)))
  const all = [...begins, ...held]
  const sum = all.reduce((a, x) => a + x.sum, 1e-12)
  const bright = all.reduce((a, x) => a + (x.octaves ?? 0) * x.sum, 0) / sum
  const start = begins.reduce((a, x) => a + (x.octaves ?? 0) * x.sum, 0) / begins.reduce((a, x) => a + x.sum, 1e-12)
  const low = all.reduce((a, x) => a + x.low, 0) / sum
  // What turns back and forth, not what fades away: the steps from piece to piece without the way from the first to the last.
  const loud = held.filter((x) => db(x.sum) > db(sum) - 40)
  const turns = (xs) => xs.slice(1).reduce((a, x, i) => a + Math.abs(x - xs[i]), 0) - Math.abs(xs.at(-1) - xs[0])
  const moves = loud.length > 8 ? turns(loud.map((x) => db(x.sum))) / 6 + 2 * turns(loud.map((x) => x.octaves ?? 0)) : 0
  return [...heights, whole(9 * bright), whole(9 * start), whole(63 * low), whole(4 * moves)].map((x) => LETTERS[x]).join('')
}

async function work(part, of) {
  const play = openPlayer()
  const { sounds } = list()
  for (let i = part; i < sounds.length; i += of) {
    const { kind, index, instrument, group, home } = sounds[i]
    const { phrase, note } = parts(group, home)
    const rows = group === 'Drums' && !home ? phrase : [[0, HELD, note[0][2]]]
    process.send({ kind, index, instrument, letters: letters(await play(sounds[i], rows, { most: 4 })) })
  }
}

async function main() {
  const found = new Map()
  // Makes the list once, before several ask for it.
  list()
  const of = Math.max(1, availableParallelism())
  await Promise.all(Array.from({ length: of }, (_, part) => new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--part', part, of])
    child.on('message', (x) => {
      if (!found.has(x.kind)) found.set(x.kind, { title: x.instrument, sounds: [] })
      found.get(x.kind).sounds[x.index] = x.letters
    })
    child.on('exit', (code) => code ? reject(Error(`Part ${part} failed`)) : resolve())
  })))
  const arms = [...found].toSorted((a, b) => a[0] - b[0]).map(([kind, { title, sounds }]) =>
    `        // ${title}\n        ${kind} => "${Array.from(sounds, (x) => x ?? '-'.repeat(24)).join('')}"\n`)
  const file = join(fileURLToPath(new URL('..', import.meta.url)), 'app/sound_pictures.blood')
  const text = `/// How each built-in sound begins and ends, written by tools/sound_pictures.mjs. 24 letters for each sound; see there.\nnamespace app;\n\n/// The letters of all sounds of an instrument, empty for one without pictures.\npriv fn sound_letters(kind: u32) -> str {\n    match kind {\n${arms.join('')}        _ => ""\n    }\n}\n`
  writeFileSync(file, text)
  console.log(`${[...found.values()].reduce((n, { sounds }) => n + sounds.length, 0)} sounds, ${Math.round(text.length / 1024)} KB`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, part, of] = process.argv.slice(2)
  if (flag === '--part') { await work(Number(part), Number(of)); process.disconnect() } else await main()
}
