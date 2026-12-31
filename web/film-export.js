// Puts the finished music under the picture of the song's video. The picture is copied as it is.
import { box, full, movieDetails, sampleEntry, uint } from './encode.js'
import { join } from './file-tags.js'
import { readWebM, writeWebM } from './webm.js'
import { readMovie, writeMovie } from './mp4.js'

const CODECS = ['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'vp09']
const latin = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0))

/**
 * What an export needs to know of a video: `{ track, seconds }`. Throws a sentence for the person if its picture cannot be
 * copied into a new file.
 */
export async function readFilm(file, signal) {
  const head = new DataView(await file.slice(0, 4).arrayBuffer())
  if (head.byteLength === 4 && head.getUint32(0) === 0x1a45dfa3) return readWebM(file, signal)
  const { tracks: found, kinds } = await readMovie(file, 'vide', signal)
  const tracks = found.filter(({ samples }) => samples.sizes.length)
  const track = tracks.find(({ codec }) => CODECS.includes(codec))
  if (!track) {
    throw Error(tracks.length ? 'Only videos in H.264, H.265, AV1 or VP9 can be exported with the music.' : 'This file has no picture to export.')
  }
  const { samples, scale } = track
  let end = samples.end
  for (let i = 0; i < samples.times.length; i++) end = Math.max(end, (samples.times[i + 1] ?? samples.end) + samples.delays[i])
  if (!track.edits.length) {
    // The first picture may be shown a little after its time. Without sound beside it, players begin with it all the same.
    let start = samples.times[0]
    if (!kinds.includes('soun')) start = samples.times.reduce((least, time, i) => Math.min(least, time + samples.delays[i]), Infinity)
    track.edits.push({ start, length: Infinity })
  }
  for (const edit of track.edits) if (edit.start >= 0) edit.length = Math.max(0, Math.min(edit.length, (end - edit.start) / scale))
  const seconds = track.edits.reduce((sum, { length }) => sum + length, 0)
  if (!(seconds > 0 && seconds < 1e6)) throw Error('This file has no picture to export.')
  return { track, seconds }
}

/** The picture from `from` to `to`, in seconds of the video, after `lead` seconds without one. */
function cut(file, { track }, from, to, lead) {
  const { scale, samples } = track
  const edits = lead > 0 ? [{ start: -1, length: lead }] : []
  let first = Infinity, end = -Infinity
  let at = 0
  for (const edit of track.edits) {
    const a = Math.max(from, at), b = Math.min(to, at + edit.length)
    if (b > a) {
      const start = edit.start < 0 ? -1 : Math.round(edit.start + (a - at) * scale)
      edits.push({ start, length: b - a })
      if (start >= 0) {
        first = Math.min(first, start)
        end = Math.max(end, start + (b - a) * scale)
      }
    }
    at += edit.length
  }
  if (end < first) throw Error('The video does not play in this range. Choose another range or turn off “With the video”.')

  // Begin at a picture that needs none before it, and end with the last that is seen. Those between are kept in any case.
  const { times, delays, sync } = samples
  let begin = 0, last = 0, opening = -1
  for (let i = 0; i < times.length; i++) {
    const shown = times[i] + delays[i]
    if (sync[i] && shown <= first) begin = i
    if (shown < end) last = i
    if (shown <= edits[0].start && (opening < 0 || shown > times[opening] + delays[opening])) opening = i
  }
  const slice = (list) => list.slice(begin, last + 1)
  // A start between two pictures cuts the first of them short. Some players would move it, and the sound would be apart.
  const later = slice(delays)
  if (opening >= begin) later[opening - begin] = edits[0].start - times[opening]
  for (const edit of edits) if (edit.start >= 0) edit.start = Math.max(0, edit.start - times[begin])
  return {
    ...track, source: file, edits,
    samples: {
      offsets: slice(samples.offsets), sizes: slice(samples.sizes), times: slice(times), delays: later, sync: slice(sync),
      end: times[last + 1] ?? samples.end,
    },
  }
}

const float64 = (value) => {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, value)
  return new Uint8Array(view.buffer)
}

/** The sound of a WAV file as QuickTime holds it, without a change. */
async function wavTrack(file) {
  // Our own files have the format and the data within the first bytes.
  const head = new DataView(await file.slice(0, 256).arrayBuffer())
  const found = {}
  for (let at = 12; at + 8 <= head.byteLength; at += 8 + head.getUint32(at + 4, true)) {
    found[String.fromCharCode(...new Uint8Array(head.buffer, at, 4))] ??= { start: at + 8, size: head.getUint32(at + 4, true) }
  }
  const { 'fmt ': format, data } = found
  if (!format || !data) throw Error('The sound could not be put into the video.')
  const channels = head.getUint16(format.start + 2, true)
  const rate = head.getUint32(format.start + 4, true)
  const bits = head.getUint16(format.start + 14, true)
  const each = channels * (bits / 8)
  const count = data.size / each
  // Packed, and either floating point or signed whole numbers.
  const kind = 8 | (bits === 32 ? 1 : 4)
  const entry = box('lpcm', uint(0), uint(1), uint(2 << 16), uint(0), uint((3 << 16) | 16), uint(0xfffe0000), uint(65536), uint(72), float64(rate),
    uint(channels), uint(0x7f000000), uint(bits), uint(kind), uint(each), uint(1))
  return {
    kind: 'soun', scale: rate, source: file, description: box('stsd', uint(0), uint(1), entry),
    edits: [{ start: 0, length: count / rate }], samples: { each, count, start: data.start },
  }
}

const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const RATES = [44100, 48000, 32000]
// Samples in a frame, and those that every decoder is late.
const FRAME = 1152, LATE = 529

/** The sound of an MP3 file of `encode.js`, frame by frame. */
async function mp3Track(file) {
  const data = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(data.buffer)
  let at = data[0] === 0x49 ? 10 + data.subarray(6, 10).reduce((sum, x) => sum * 128 + x, 0) : 0
  const offsets = [], sizes = []
  let rate, bitrate
  while (at + 4 <= data.length && data[at] === 0xff && data[at + 1] >> 1 === 0x7d) {
    bitrate = KBPS[data[at + 2] >> 4] * 1000
    rate = RATES[(data[at + 2] >> 2) & 3]
    const size = Math.floor(144 * bitrate / rate) + ((data[at + 2] >> 1) & 1)
    if (!(size > 4) || at + size > data.length) break
    offsets.push(at)
    sizes.push(size)
    at += size
  }
  // The first frame is no sound: it says how much of the others to leave out at both ends.
  const channels = data[offsets[0] + 3] >> 6 === 3 ? 1 : 2
  const info = offsets[0] + (channels === 1 ? 21 : 36)
  if (offsets.length < 2 || view.getUint32(info) !== 0x496e666f) throw Error('The sound could not be put into the video.')
  const cut = view.getUint32(info + 140) & 0xffffff
  offsets.shift()
  sizes.shift()
  const count = offsets.length * FRAME
  const list = (value) => offsets.map(value)
  return {
    kind: 'soun', scale: rate, source: file, description: full('stsd', uint(1), sampleEntry(rate, bitrate, null, channels)),
    edits: [{ start: (cut >> 12) + LATE, length: (count - (cut >> 12) - (cut & 4095)) / rate }],
    samples: { offsets, sizes, times: list((_, i) => i * FRAME), delays: list(() => 0), sync: list(() => true), end: count },
  }
}

/**
 * A video file with the picture of `file` and the sound of `sound`, an M4A, MP3 or WAV file that `encode.js` or `wav.js` made.
 * M4A and MP3 give an MP4, and WAV a MOV with the same uncompressed sound, which Firefox plays without sound. `start` is where the sound begins in seconds of the video,
 * negative if the video begins later. With `whole` the picture goes on to its end, even if the sound is shorter. `film` comes
 * from `readFilm`, and `tags` are as in `file-tags.js`.
 */
export async function filmFile({ file, film, sound, start, whole, tags = {}, signal }) {
  if (film.webm) return writeWebM({ file, film, sound, start, whole, tags, signal })
  const begin = new TextDecoder('latin1').decode(await sound.slice(0, 4).arrayBuffer())
  const wav = begin === 'RIFF'
  const [heard] = wav ? [await wavTrack(sound)] : /^(ID3|\xff\xfb)/.test(begin) ? [await mp3Track(sound)] : (await readMovie(sound, 'soun')).tracks
  heard.source = sound
  const length = heard.edits.reduce((sum, edit) => sum + edit.length, 0)
  const lead = Math.max(0, -start)
  const picture = cut(file, film, Math.max(0, start), whole ? Infinity : start + length, lead)
  return writeMovie({
    head: wav ? box('ftyp', latin('qt  '), uint(0), latin('qt  ')) : box('ftyp', join(latin('isom'), uint(512), latin('isomiso2mp41mp42'))),
    tracks: [picture, heard],
    about: [movieDetails(tags)],
    type: wav ? 'video/quicktime' : 'video/mp4',
  })
}
