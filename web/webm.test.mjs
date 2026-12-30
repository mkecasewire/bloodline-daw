import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { ogg, uint } from './encode.js'
import { join } from './file-tags.js'
import { filmFile, readFilm } from './film-export.js'

const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer())
const text = (s) => new TextEncoder().encode(s)
const field = (id, ...parts) => {
  const data = join(...parts)
  return join([id, 128 + data.length], data)
}

// As from a recorder, without a duration or a size for the segment or its clusters.
function recording(codec = 'V_VP8', gap = []) {
  const track = field(0xae, field(0xd7, [5]), field(0x83, [1]), field(0x86, text(codec)),
    field(0xe0, field(0xb0, [16]), field(0xba, [16])))
  const block = (time, flags, n) => field(0xa3, [0x85, 0, time, flags, n])
  const cluster = (time) => join(uint(0x1f43b675), [255], field(0xe7, [time]))
  return new Blob([uint(0x1a45dfa3), Uint8Array.of(135, 66, 130, 132), text('webm'), uint(0x18538067),
    Uint8Array.of(255), uint(0x1654ae6b), Uint8Array.of(128 + track.length), track, ...gap,
    cluster(0), block(0, 128, 11), block(40, 0, 12), cluster(80), block(0, 128, 13), block(40, 0, 14)])
}

const sound = () => ogg(Array(11).fill(Uint8Array.of(252, 255, 254)), 9600, 312, {})

test('unknown sizes, two clusters and a later video start for each codec', async () => {
  for (const codec of ['V_VP8', 'V_VP9', 'V_AV1']) {
    const file = recording(codec)
    const film = await readFilm(file)
    assert.equal(film.seconds, 0.16)
    const out = await filmFile({ file, film, sound: await sound(), start: -0.1, whole: true })
    assert.equal(out.type, 'video/webm')
    const { frames, track } = await readFilm(out)
    assert.equal(track.codec, codec)
    assert.deepEqual(frames.map((f) => f.time), [100, 140, 180, 220])
    assert.deepEqual(await Promise.all(frames.map(async (f) => (await bytes(out.slice(f.offset, f.end)))[0])), [11, 12, 13, 14])
  }
})

test('truncation, bad headers and empty ranges are refused', async () => {
  const file = recording()
  for (const size of [5, 15, file.size - 1]) await assert.rejects(readFilm(file.slice(0, size)), /WebM/)
  await assert.rejects(readFilm(recording('V_UNKNOWN')), /VP8/)
  await assert.rejects(filmFile({ file, film: await readFilm(file), sound: await sound(), start: 1 }), /range/)
})

test('skip an element larger than 4 GiB without reading its contents', async () => {
  const gap = 2 ** 32
  // A virtual Void element with a five-byte size and no physical storage.
  const small = recording('V_VP8', [Uint8Array.of(0xec, 9, 0, 0, 0, 0)])
  const at = (await bytes(small)).indexOf(0xec) + 6
  const file = {
    size: small.size + gap,
    slice(start, end) {
      assert.ok(end - start <= 32768)
      if (start >= at + gap) return small.slice(start - gap, end - gap)
      assert.ok(start < at)
      if (end <= at) return small.slice(start, end)
      return new Blob([small.slice(start, at), new Uint8Array(end - at)])
    },
  }
  const film = await readFilm(file)
  assert.ok(film.frames[0].offset > gap)
  const out = await filmFile({ file, film, sound: await sound(), start: 0.09 })
  assert.equal((await readFilm(out)).frames.length, 2)
})

test('cut between keyframes keeps a flash and an Opus click together within 10 ms', async (t) => {
  const ffmpeg = (...args) => spawnSync('ffmpeg', ['-hide_banner', ...args, 'pipe:1'])
  const picture = ffmpeg('-f', 'lavfi', '-i', "color=black:s=64x64:r=25:d=3,drawbox=c=white:t=fill:enable='between(t,1.99,2.1)'",
    '-c:v', 'libvpx-vp9', '-g', '40', '-f', 'webm')
  const click = ffmpeg('-f', 'lavfi', '-i', "aevalsrc='between(t,0.7,0.72)*0.8*sin(2*PI*1000*t)':s=48000:d=1.5",
    '-ac', '2', '-c:a', 'libopus', '-f', 'ogg')
  if (picture.status !== 0 || click.status !== 0) return t.skip('Needs ffmpeg with VP9 and Opus')
  const file = new Blob([picture.stdout])
  const out = await filmFile({ file, film: await readFilm(file), sound: new Blob([click.stdout]), start: 1.3 })
  const decoded = spawnSync('ffmpeg', ['-hide_banner', '-i', 'pipe:0', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG',
    '-af', 'silencedetect=n=-30dB:d=0.2', '-f', 'null', '-'], { input: await bytes(out) })
  const log = decoded.stderr.toString()
  assert.equal(decoded.status, 0, log)
  const flash = [...log.matchAll(/pts_time:([\d.]+)[^]*?YAVG=([\d.]+)/g)].find(([, , level]) => level > 150)
  const heard = /silence_end: ([\d.]+)/.exec(log)
  assert.ok(Math.abs(flash?.[1] - 0.7) < 0.01 && Math.abs(heard?.[1] - flash?.[1]) < 0.01, `flash ${flash?.[1]}, click ${heard?.[1]}`)
})

test('a range before the picture is refused and Stop interrupts copying', async () => {
  const file = recording()
  const film = await readFilm(file)
  const audio = await sound()
  const later = await filmFile({ file, film, sound: audio, start: -1, whole: true })
  await assert.rejects(filmFile({ file: later, film: await readFilm(later), sound: audio, start: 0 }), /range/)
  const stop = new AbortController()
  let count = 0
  const long = { ...film, frames: [film.frames[0], ...Array(2047).fill(film.frames[1])] }
  const source = { slice(a, b) {
    if (++count === 1) stop.abort()
    return file.slice(a, b)
  } }
  await assert.rejects(filmFile({ file: source, film: long, sound: audio, start: 0, signal: stop.signal }), { name: 'AbortError' })
  assert.ok(count > 0 && count < long.frames.length)
})
