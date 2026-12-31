import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { openAsBlob } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as path } from 'node:path'
import { test } from 'node:test'
import { box, encode, full, m4a, uint, word, zeros } from './encode.js'
import { join } from './file-tags.js'
import { filmFile, readFilm } from './film-export.js'
import { readMovie, writeMovie } from './mp4.js'

const latin = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const RATE = 25
const SCALE = 12800
const TICK = SCALE / RATE
const stsd = (codec) => full('stsd', uint(1), box(codec, zeros(6), word(1), zeros(70), box('avcC', uint(0x01640028))))

// Pictures of different lengths, each beginning with its number. Every group of ten is I P B B P B B P B B in the order of
// decoding, so a picture is shown at another place than it is stored. A player shows them two later than they are decoded.
const ORDER = [0, 3, 1, 2, 6, 4, 5, 9, 7, 8]
const shownAs = (i) => i - (i % 10) + ORDER[i % 10]
const picture = (i) => join(word(shownAs(i)), new Uint8Array(5 + (i * 7) % 40).fill(i))

function pictures(count) {
  const data = Array.from({ length: count }, (_, i) => picture(i))
  let at = 0
  const samples = { offsets: [], sizes: [], times: [], delays: [], sync: [], end: count * TICK }
  for (const [i, bytes] of data.entries()) {
    samples.offsets.push(at)
    samples.sizes.push(bytes.length)
    samples.times.push(i * TICK)
    samples.delays.push((shownAs(i) - i + 2) * TICK)
    samples.sync.push(i % 10 === 0)
    at += bytes.length
  }
  return { source: new Blob(data), samples }
}

/** A video of so many pictures at 25 per second. */
const movie = (count, { codec = 'avc1', edits = [{ start: 2 * TICK, length: count / RATE }] } = {}) => writeMovie({
  head: box('ftyp', latin('isom'), uint(0)), type: 'video/mp4',
  tracks: [{ kind: 'vide', scale: SCALE, description: stsd(codec), edits, ...pictures(count) }],
})

/** The same as `movie`, made of fragments of ten pictures and without an edit list. */
async function fragmented(count) {
  const { source, samples } = pictures(count)
  const whole = await movie(1)
  const { tracks: [{ description, shape }] } = await readMovie(whole, 'vide')
  const trak = box('trak', box('tkhd', uint(3), zeros(8), uint(7), zeros(24), shape), box('mdia',
    full('mdhd', zeros(8), uint(SCALE), uint(0), uint(0)), full('hdlr', uint(0), latin('vide'), zeros(13)),
    box('minf', box('stbl', description, full('stts', uint(0)), full('stsc', uint(0)), full('stsz', uint(0), uint(0)), full('stco', uint(0))))))
  const mvhd = full('mvhd', zeros(8), uint(1000), uint(0), zeros(80))
  const parts = [box('ftyp', latin('iso5'), uint(0)), box('moov', mvhd, trak, box('mvex', full('trex', uint(7), uint(1), uint(TICK), uint(0), uint(0x10000))))]
  for (let from = 0; from < count; from += 10) {
    const n = Math.min(10, count - from)
    const rows = samples.sizes.slice(from, from + n).flatMap((size, i) => [uint(size), uint(samples.delays[from + i])])
    const moof = (offset) => box('moof', full('mfhd', uint(1)), box('traf', box('tfhd', uint(0x20000), uint(7)), full('tfdt', uint(from * TICK)),
      box('trun', uint(0xa05), uint(n), uint(offset), uint(0), ...rows)))
    const bytes = new Uint8Array(await source.slice(samples.offsets[from], samples.offsets[from] + samples.sizes.slice(from, from + n).reduce((a, b) => a + b, 0)).arrayBuffer())
    parts.push(moof(moof(0).length + 8), box('mdat', bytes))
  }
  return new Blob(parts)
}

/** A WAV file with a ramp, so that every frame is known. */
function wav(frames, rate = 48000) {
  const view = new DataView(new ArrayBuffer(44 + frames * 4))
  new Uint8Array(view.buffer).set(latin('RIFF    WAVEfmt '))
  view.setUint32(4, 36 + frames * 4, true)
  for (const [at, value] of [[16, 16], [24, rate], [28, rate * 4], [40, frames * 4]]) view.setUint32(at, value, true)
  for (const [at, value] of [[20, 1], [22, 2], [32, 4], [34, 16]]) view.setUint16(at, value, true)
  new Uint8Array(view.buffer).set(latin('data'), 36)
  for (let i = 0; i < frames; i++) view.setInt32(44 + i * 4, i, true)
  // What follows the sound is not sound.
  return new Blob([view, latin('LIST'), uint(0)])
}

/** What a player shows: the number of the picture at a time in seconds, or null before the first. */
async function player(file) {
  const { tracks: [{ samples, edits, scale }] } = await readMovie(file, 'vide')
  const data = new Uint8Array(await file.arrayBuffer())
  return (time) => {
    let at = 0
    for (const { start, length } of edits) {
      if (time < at + length) {
        if (start < 0) return null
        const media = start + (time - at) * scale
        let best = -1
        const shown = (i) => samples.times[i] + samples.delays[i]
        for (let i = 0; i < samples.times.length; i++) if (shown(i) <= media + 0.5 && (best < 0 || shown(i) > shown(best))) best = i
        return data[samples.offsets[best]] * 256 + data[samples.offsets[best] + 1]
      }
      at += length
    }
    return null
  }
}

async function make(file, sound, start, whole = false, tags) {
  return filmFile({ file, film: await readFilm(file), sound, start, whole, tags })
}

test('the picture comes out as it was, and the sound under it', async () => {
  const file = await movie(100)
  const sound = wav(48000 * 4)
  const made = await make(file, sound, 0, true)
  assert.equal(made.type, 'video/quicktime')
  const [before, after] = await Promise.all([file, made].map(player))
  for (let i = 0; i < 100; i++) assert.equal(after((i + 0.5) / RATE), i)
  assert.equal(before(1.02), 25)
  // Every byte of the sound, in one row.
  const { tracks: [track] } = await readMovie(made, 'soun')
  assert.equal(track.samples.sizes.length, 192000)
  const bytes = new DataView(await made.arrayBuffer())
  for (let i = 0; i < 192000; i += 997) assert.equal(bytes.getInt32(track.samples.offsets[i], true), i)
  // The way to decode it is untouched, and no sound of the video came along.
  const [a, b] = await Promise.all([file, made].map((x) => readMovie(x, 'vide')))
  assert.deepEqual(b.tracks[0].description, a.tracks[0].description)
  assert.deepEqual(b.kinds, ['vide', 'soun'])
})

test('a start inside the video shows the right picture at once', async () => {
  for (const file of [await movie(100), await fragmented(100)]) {
    const made = await make(file, wav(48000), 1.42)
    const show = await player(made)
    for (const t of [0, 0.1, 0.5, 0.98]) assert.equal(show(t), Math.floor((1.42 + t) * RATE + 0.01), `at ${t}`)
    const { tracks: [{ samples, edits }] } = await readMovie(made, 'vide')
    // Players that move the start to a whole picture find one there.
    assert.ok(samples.times.some((time, i) => time + samples.delays[i] === edits[0].start))
    // Only from the last whole picture before it, and nothing long after the end.
    assert.ok(samples.sync[0] && samples.sizes.length < 40)
    assert.ok(Math.abs(edits[0].length - 1) < 0.001)
  }
})

test('a video that begins later waits, and one that is over leaves the sound alone', async () => {
  const file = await movie(50)
  const show = await player(await make(file, wav(48000 * 5), -1.5))
  assert.equal(show(1.49), null)
  assert.equal(show(1.51), 0)
  assert.equal(show(2.51), 25)
  assert.equal(show(4), null)
  await assert.rejects(make(file, wav(48000), 3), /does not play in this range/)
})

test('what the video leaves out stays out', async () => {
  // One second of black, then the pictures 50 to 74, then 10 to 34.
  const at = (i) => (i + 2) * TICK
  const file = await movie(100, { edits: [{ start: -1, length: 1 }, { start: at(50), length: 1 }, { start: at(10), length: 1 }] })
  const show = await player(await make(file, wav(48000 * 2), 0.5))
  assert.deepEqual([0.2, 0.52, 1.02, 1.52, 1.9].map(show), [null, 50, 63, 10, 20])
})

test('AAC goes into an MP4 with its delay', async () => {
  const packets = Array.from({ length: 60 }, (_, i) => new Uint8Array(20 + i).fill(i))
  const sound = await m4a(packets, 48000, 2112, 48000, 128000, Uint8Array.of(0x11, 0x90), 'Night')
  const made = await make(await movie(50), sound, 0, false, { title: 'Night' })
  assert.equal(made.type, 'video/mp4')
  const { tracks: [track] } = await readMovie(made, 'soun')
  assert.deepEqual(track.edits, [{ start: 2112, length: 1 }])
  const bytes = new Uint8Array(await made.arrayBuffer())
  assert.ok(track.samples.offsets.every((at, i) => bytes[at] === i && bytes[at + track.samples.sizes[i] - 1] === i))
  assert.ok(new TextDecoder().decode(bytes).includes('Night'))
})

test('files that cannot be used say why', async () => {
  await assert.rejects(readFilm(new Blob([uint(0x1a45dfa3), zeros(100)])), /WebM/)
  await assert.rejects(readFilm(new Blob([latin('Not a video at all')])), /Only MP4 and MOV/)
  await assert.rejects(readFilm(new Blob([])), /Only MP4 and MOV/)
  await assert.rejects(readFilm(await movie(10, { codec: 'apcn' })), /H\.264/)
})

test('damaged files and hostile numbers end in a sentence, soon', async () => {
  let seed = 7
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  for (const file of [await movie(30), await fragmented(30)]) {
    const good = new Uint8Array(await file.arrayBuffer())
    for (let round = 0; round < 1500; round++) {
      let bad = good.slice()
      if (round % 3 === 0) bad = bad.slice(0, random(bad.length))
      else for (let n = 1 + random(4); n > 0; n--) {
        const at = random(Math.min(bad.length, 900))
        if (round % 3 === 1) bad[at] = random(256)
        else bad.set([uint(0xffffffff), uint(0), uint(0x7fffffff), uint(1)][random(4)].subarray(0, bad.length - at), at)
      }
      const start = performance.now()
      try {
        await make(new Blob([bad]), wav(4800), 0.3)
      } catch (error) {
        assert.equal(error.constructor, Error, error.stack)
        assert.match(error.message, /^[A-Z].*\.$/, error.stack)
      }
      assert.ok(performance.now() - start < 2000, `round ${round}`)
    }
  }
})

test('more than four gigabytes get long places', async () => {
  // The pieces are only named, so nothing has to be as large as it says.
  const huge = { size: 6e9, slice: () => new Blob([]) }
  const { samples } = pictures(3)
  const made = writeMovie({
    head: box('ftyp', latin('isom'), uint(0)), type: 'video/mp4',
    tracks: [{ kind: 'vide', scale: 1, description: stsd('avc1'), edits: [{ start: 0, length: 3 }], source: huge,
      samples: { ...samples, times: [0, 1, 2], end: 3, delays: [0, 0, 0], offsets: [0, 2e9, 4e9], sizes: [2e9, 2e9, 2e9] } }],
  })
  const bytes = new DataView(await made.arrayBuffer())
  const at = new TextDecoder('latin1').decode(bytes).indexOf('co64')
  assert.equal(bytes.getUint32(at + 8), 3)
  assert.equal(bytes.getUint32(at + 28) * 2 ** 32 + bytes.getUint32(at + 32), 4e9 + made.size)
})

/** An MP3 of our own encoder. */
async function mp3(frames, value) {
  globalThis.fetch = async () => new Response(await readFile(new URL('../dist/mp3.wasm', import.meta.url)))
  const side = Float32Array.from({ length: frames }, (_, i) => value(i))
  return encode({ blocks: [[side, side]], frames, peak: 0.8 }, 48000, { format: 'mp3', bitrate: 192000, title: 'Rain' })
}

test('an MP3 goes into an MP4 frame by frame, for browsers that cannot make AAC', async () => {
  const sound = await mp3(48000 * 2, (i) => 0.5 * Math.sin(i / 20))
  const made = await make(await movie(100), sound, 0)
  assert.equal(made.type, 'video/mp4')
  const { tracks: [{ codec, edits, samples, scale }] } = await readMovie(made, 'soun')
  assert.deepEqual([codec, scale, edits[0].length], ['mp4a', 48000, 2])
  const [before, after] = (await Promise.all([sound, made].map((file) => file.arrayBuffer()))).map((bytes) => Buffer.from(bytes))
  const frames = samples.offsets.map((at, i) => after.subarray(at, at + samples.sizes[i]))
  // All of the MP3 but its tag and the first frame, which holds no sound.
  assert.ok(before.subarray(-frames.reduce((sum, { length }) => sum + length, 0)).equals(Buffer.concat(frames)))
  assert.equal(frames.length, Math.ceil((48000 * 2 + edits[0].start) / 1152))
})

test('a flash and a click stay together in a real video', async (t) => {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return t.skip('ffmpeg is not installed')
  const folder = await mkdtemp(path(tmpdir(), 'film-'))
  const ffmpeg = (...args) => spawnSync('ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8' })
  try {
    // The flash is at 2 s of the video, and the click at 0.7 s of the sound, which begins at 1.3 s,
    // between two pictures.
    const film = path(folder, 'film.mp4')
    const { status, stderr } = ffmpeg('-f', 'lavfi', '-i', "color=black:s=64x64:r=25:d=4,drawbox=c=white:t=fill:enable='between(t,1.99,2.1)'",
      '-c:v', 'libx264', '-bf', '3', '-g', '40', '-pix_fmt', 'yuv420p', film)
    if (status !== 0) return t.skip(`ffmpeg cannot make H.264: ${stderr.slice(-200)}`)
    for (const [codec, name] of [['pcm_s24le', 'sound.wav'], ['aac', 'sound.m4a'], ['', 'sound.mp3']]) {
      const sound = path(folder, name)
      if (codec) ffmpeg('-f', 'lavfi', '-i', "aevalsrc='between(t,0.7,0.72)*0.8*sin(2*PI*1000*t)':s=48000:d=2", '-ac', '2', '-c:a', codec, sound)
      else await writeFile(sound, new Uint8Array(await (await mp3(96000, (i) => (i >= 33600 && i < 34560 ? 0.8 * Math.sin(i * Math.PI / 24) : 0))).arrayBuffer()))
      const made = await make(await openAsBlob(film), await openAsBlob(sound), 1.3)
      const out = path(folder, 'out.mov')
      await writeFile(out, new Uint8Array(await made.arrayBuffer()))
      const seen = ffmpeg('-i', out, '-an', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-').stderr
      const flash = [...seen.matchAll(/pts_time:([\d.]+)[^]*?YAVG=([\d.]+)/g)].find(([, , level]) => level > 150)
      const click = /silence_end: ([\d.]+)/.exec(ffmpeg('-i', out, '-vn', '-af', 'silencedetect=n=-30dB:d=0.2', '-f', 'null', '-').stderr)
      assert.ok(Math.abs(flash[1] - 0.7) < 0.01 && Math.abs(click[1] - 0.7) < 0.01, `${flash?.[1]} and ${click?.[1]}`)
    }
  } finally {
    await rm(folder, { recursive: true })
  }
})
