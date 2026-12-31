// A video with the words of a song, for `film-export.js` to put the sound under.
import { wording } from './desktop.js'
import { box, full, uint, word, zeros } from './encode.js'
import { join } from './file-tags.js'
import { paintSung, sungLetters, sungPart } from './sung.js'

const WIDTH = 1280
const HEIGHT = 720
const RATE = 25
// Ticks per second of the video, a whole number for every picture.
const SCALE = 12800
const TICK = SCALE / RATE
// A picture that needs none before it, so often at least.
const KEY_S = 2
const CODECS = ['avc1.4d001f', 'avc1.42001f', 'vp09.00.31.08']
const FONT = 'system-ui, sans-serif'
// The words that were sung, of a line whose words have times.
const SUNG = '#ffd257'

/** What is on the screen at a time: the line that is sung and the one after it. Before the first line the title is there. `sung` says which letters were sung, if the words have times. */
export function wordsAt(words, seconds) {
  const now = words.findLast(({ start_s, end_s }) => start_s <= seconds && seconds < end_s)
  const next = words.find(({ start_s }) => start_s > seconds)
  const shown = { now: now?.text ?? '', next: next?.text ?? '', title: !words.length || seconds < words[0].start_s }
  return now?.words ? { ...shown, sung: sungLetters(now.text, now.words, seconds) } : shown
}

/** `text` in lines of at most `most` as `width` measures them. A word that is longer has a line of its own. */
export function wrapWords(text, most, width) {
  const lines = []
  for (const piece of text.split(/\s+/).filter(Boolean)) {
    const longer = lines.length ? `${lines.at(-1)} ${piece}` : piece
    if (lines.length && width(longer) <= most) lines[lines.length - 1] = longer
    else lines.push(piece)
  }
  return lines
}

function draw(canvas, title, shown) {
  const put = (text, size, weight, colour, middle, most, sung) => {
    let lines
    do {
      canvas.font = `${weight} ${size}px ${FONT}`
      lines = wrapWords(text, WIDTH - 160, (line) => canvas.measureText(line).width)
      if (lines.length <= most && lines.every((line) => canvas.measureText(line).width <= WIDTH - 160)) break
      size -= 4
    } while (size > 20)
    let at = 0
    for (const [i, line] of lines.entries()) {
      const { part, next } = sungPart(line, sung ?? [], at)
      at = next
      paintSung(canvas, line, part, WIDTH / 2, (done) => {
        canvas.fillStyle = done ? SUNG : colour
        canvas.fillText(line, WIDTH / 2, middle + (i - (lines.length - 1) / 2) * size * 1.25, WIDTH - 80)
      })
    }
  }
  canvas.fillStyle = '#17191d'
  canvas.fillRect(0, 0, WIDTH, HEIGHT)
  canvas.textAlign = 'center'
  canvas.textBaseline = 'middle'
  if (shown.title) put(title, 64, 600, '#ffffff', 270, 3)
  put(shown.now, 72, 600, '#ffffff', 300, 3, shown.sung)
  put(shown.next, 40, 400, '#9aa0a8', 560, 2)
}

/** How a player decodes the pictures, from what the encoder says about them. */
export function describe({ codec, description }) {
  const kind = codec.slice(0, 4)
  let config
  if (kind === 'avc1') {
    if (!description) throw Error('Bloodline cannot make a video.')
    config = box('avcC', ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description))
  } else {
    const [, profile, level, bits] = codec.split('.').map(Number)
    // Eight bits a colour at a quarter of the places, in the colours of HD video.
    config = box('vpcC', uint(1 << 24), Uint8Array.of(profile, level, (bits << 4) | 2, 1, 1, 1), word(0))
  }
  return full('stsd', uint(1), box(kind, zeros(6), word(1), zeros(16), word(WIDTH), word(HEIGHT), uint(72 << 16), uint(72 << 16), uint(0), word(1), zeros(32), word(24), word(0xffff), config))
}

/** The encoded pictures, `{ data, sync, shown }` in the order of decoding, as `{ file, film }` for `filmFile`. */
export function movieOf(pictures, config, count) {
  const samples = { offsets: [], sizes: [], times: [], delays: [], sync: [], end: pictures.length * TICK }
  let at = 0
  for (const [i, { data, sync, shown }] of pictures.entries()) {
    samples.offsets.push(at)
    samples.sizes.push(data.length)
    samples.times.push(i * TICK)
    samples.delays.push((shown - i) * TICK)
    samples.sync.push(sync)
    at += data.length
  }
  const shape = join(uint(65536), zeros(12), uint(65536), zeros(12), uint(0x40000000), uint(WIDTH << 16), uint(HEIGHT << 16))
  const track = { kind: 'vide', codec: config.codec.slice(0, 4), scale: SCALE, shape, description: describe(config), edits: [{ start: 0, length: count / RATE }], samples }
  return { file: new Blob(pictures.map(({ data }) => data)), film: { track, seconds: count / RATE } }
}

/** Draws and encodes the words of a song that lasts `seconds`. Throws a sentence for the person where the browser cannot. */
export async function singAlong({ words, title, seconds, signal }, onProgress = () => {}) {
  if (typeof VideoEncoder === 'undefined') throw Error(wording('This browser cannot make the video with the words. Try Chrome or Edge.', 'Video with words is unavailable.'))
  let config
  for (const codec of CODECS) {
    const wanted = { codec, width: WIDTH, height: HEIGHT, bitrate: 1_000_000, framerate: RATE }
    if ((await VideoEncoder.isConfigSupported(wanted).catch(() => null))?.supported) { config = wanted; break }
  }
  if (!config) throw Error(wording('This browser cannot make the video with the words. Try Chrome or Edge.', 'Video with words is unavailable.'))
  const screen = new OffscreenCanvas(WIDTH, HEIGHT)
  const canvas = screen.getContext('2d', { alpha: false })
  const pictures = []
  let failed, about
  const encoder = new VideoEncoder({
    output(chunk, info) {
      about ??= info?.decoderConfig
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      pictures.push({ data, sync: chunk.type === 'key', shown: Math.round((chunk.timestamp * RATE) / 1e6) })
    },
    error: (error) => { failed = error },
  })
  try {
    encoder.configure(config)
    const count = Math.max(1, Math.ceil(seconds * RATE))
    let last
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted()
      if (failed) throw failed
      const shown = wordsAt(words, i / RATE)
      const key = JSON.stringify(shown)
      if (key !== last) draw(canvas, title, shown)
      const frame = new VideoFrame(screen, { timestamp: Math.round((i * 1e6) / RATE), duration: Math.round(1e6 / RATE) })
      encoder.encode(frame, { keyFrame: key !== last || i % (KEY_S * RATE) === 0 })
      frame.close()
      last = key
      while (encoder.encodeQueueSize > 30 && !failed) await new Promise((resolve) => setTimeout(resolve, 5))
      if (i % RATE === 0) onProgress(i / count)
    }
    await encoder.flush()
    if (failed) throw failed
    return movieOf(pictures, { codec: about?.codec ?? config.codec, description: about?.description }, count)
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
