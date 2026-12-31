// A video of the song to post: pictures drawn on a canvas, encoded by the browser, with the finished music under them.
import { wording } from './desktop.js'
import { showOmissions } from './listen-first.js'
import { available, box, full, uint, word, zeros } from './encode.js'
import { join } from './file-tags.js'
import { filmFile } from './film-export.js'
import { paintSung, sungLetters, sungPart } from './sung.js'
import { breathe } from './wasm.js'

export const FPS = 30
export const SHAPES = { wide: [1920, 1080], square: [1080, 1080], tall: [1080, 1920] }
// The first that the browser can encode, picture and sound, is used.
const FORMATS = [
  { extension: 'mp4', sound: 'aac', codecs: ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'] },
  { extension: 'webm', sound: 'opus', codecs: ['vp09.00.40.08', 'vp8'] },
]
const SOUND_BITRATE = 192000
// Seconds between pictures that need no other, so that a player can jump.
const KEY_S = 2
// How long before it is sung the first line, or one after a pause, is announced.
const SOON_S = 4
const FONT = 'system-ui,sans-serif'

// What moves

const BANDS = 32
const COLUMNS = 96
const WINDOW = 2048
const RANGE_DB = 48
const FALL_DB = 2.5

/** Turns the numbers into their spectrum in place. The length is a power of two. */
function transform(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2
    for (let k = 0; k < half; k++) {
      const c = Math.cos((-2 * Math.PI * k) / size), s = Math.sin((-2 * Math.PI * k) / size)
      for (let a = k; a < n; a += size) {
        const b = a + half
        const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
    }
  }
}

/** What the moving things need of a mix: `wave`, its loudest places from start to end, and `bands`, the spectrum at every picture. */
export function lookOf({ blocks, frames }, rate, fps = FPS) {
  const wave = new Float32Array(COLUMNS)
  let at = 0
  for (const [left, right] of blocks) {
    for (let i = 0; i < left.length; i++, at++) {
      const x = Math.floor((at * COLUMNS) / frames)
      wave[x] = Math.max(wave[x], Math.abs(left[i]), Math.abs(right[i]))
    }
  }
  const top = Math.max(1e-6, ...wave)
  for (let i = 0; i < COLUMNS; i++) wave[i] /= top

  let block = 0, start = 0
  const sample = (i) => {
    if (i < 0 || i >= frames) return 0
    while (i < start) start -= blocks[--block][0].length
    while (i >= start + blocks[block][0].length) start += blocks[block++][0].length
    return blocks[block][0][i - start] + blocks[block][1][i - start]
  }
  const edges = Array.from({ length: BANDS + 1 }, (_, i) => (45 * (14000 / 45) ** (i / BANDS) * WINDOW) / rate)
  const count = Math.max(1, Math.ceil((frames * fps) / rate))
  const levels = new Float32Array(count * BANDS)
  const re = new Float64Array(WINDOW), im = new Float64Array(WINDOW)
  let loudest = -90
  for (let n = 0; n < count; n++) {
    const from = Math.round((n * rate) / fps) - WINDOW / 2
    for (let i = 0; i < WINDOW; i++) re[i] = sample(from + i) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))
    im.fill(0)
    transform(re, im)
    for (let b = 0; b < BANDS; b++) {
      const low = Math.min(WINDOW / 2 - 1, Math.floor(edges[b]))
      const high = Math.min(WINDOW / 2, Math.max(low + 1, Math.ceil(edges[b + 1])))
      let most = 0
      for (let i = low; i < high; i++) most = Math.max(most, re[i] ** 2 + im[i] ** 2)
      // High sounds have less power but are as easy to hear.
      const db = 10 * Math.log10(most / WINDOW ** 2 + 1e-12) + (b * 18) / BANDS
      loudest = Math.max(loudest, db)
      levels[n * BANDS + b] = n ? Math.max(db, levels[(n - 1) * BANDS + b] - (FALL_DB * 30) / fps) : db
    }
  }
  return { wave, fps, bands: Uint8Array.from(levels, (db) => Math.max(0, Math.min(1, 1 + (db - loudest) / RANGE_DB)) * 255) }
}

/** The words at a time: those that are sung, and those that come next. `lines` are `{ from, to, text }` in seconds, and
 * `words` if these have times. Then `sung` says which letters were sung. */
export function wordsAt(lines, time) {
  // A line that begins between two pictures belongs to the nearer one.
  const t = time + 0.5 / FPS
  const here = lines.filter(({ from, to }) => from <= t && t < to)
  const now = here.map(({ text }) => text).join('\n')
  const next = lines.find(({ from }) => from > t)
  const shown = { now, next: next && (now || next.from - t < SOON_S) ? next.text : '' }
  return here.some(({ words }) => words) ? { ...shown, sung: here.flatMap(({ text, words }) => sungLetters(text, words, t)) } : shown
}

// Drawing

/** Where everything goes, for a picture of any size. `u` is a hundredth of its shorter side. */
function layout(w, h, motion, lyrics) {
  const u = Math.min(w, h) / 100
  const wide = w > h, tall = h > w
  const ring = motion === 'ring'
  const x = ring && wide ? w * 0.7 : w / 2
  const width = ring && wide ? w * 0.48 : w * 0.86
  const words = { x, width, y: ring && !wide ? h * (tall ? 0.68 : 0.84) : h * (motion === 'none' || ring ? 0.54 : tall ? 0.45 : 0.49), size: (ring && !wide && !tall ? 5.5 : 7.5) * u }
  return {
    u, words,
    // On a tall picture the apps put their own signs over both ends.
    title: lyrics ? { x, width, y: tall ? h * 0.15 : 11 * u, size: 5 * u } : { ...words, size: words.size * 1.2 },
    motion: ring
      ? { x: wide ? w * 0.24 : w / 2, y: h * (wide ? 0.5 : tall ? 0.4 : 0.46), r: (tall ? 21 : wide ? 24 : 15) * u }
      : { x: w * 0.07, y: h * (tall ? 0.7 : 0.83), w: w * 0.86, h: (tall ? 26 : 22) * u },
  }
}

const luminance = (colour) => [1, 3, 5].reduce((sum, at, i) => sum + (parseInt(colour.slice(at, at + 2), 16) / 255) ** 2.2 * [0.2126, 0.7152, 0.0722][i], 0)

/**
 * Draws the pictures of a video of `w` × `h`: `paint(context, seconds)`. `scene` has `colour` as #rrggbb, `picture` or null,
 * `title`, `artist`, `motion` ('wave', 'bars', 'ring' or 'none'), `lines` or null, `look` from `lookOf` or null, and `seconds`.
 */
export function createPainter(w, h, scene) {
  const { colour, picture, title, artist, motion, lines, seconds } = scene
  const place = layout(w, h, motion, !!lines)
  const ink = !picture && luminance(colour) > 0.35 ? '#15181d' : '#ffffff'
  // Before the song was heard, the preview shows an even shape.
  const look = scene.look ?? { fps: 1, wave: Float32Array.from({ length: COLUMNS }, (_, i) => 0.4 + 0.25 * Math.sin(i * 0.7)), bands: Uint8Array.from({ length: BANDS }, (_, i) => 150 - i * 3) }
  const fitted = new Map()

  /** The words in rows that fit, smaller if there are many. */
  function fit(context, text, size, width, weight, most) {
    const key = [text, size, weight].join('|')
    if (fitted.has(key)) return fitted.get(key)
    let rows
    for (const least = size * 0.55; ; size *= 0.92) {
      context.font = `${weight} ${size}px ${FONT}`
      const wideAs = (words) => context.measureText(words).width
      rows = []
      for (const line of text.split('\n')) {
        let row = ''
        for (let part of line.split(/(?<=\s)/)) {
          if (row && wideAs((row + part).trimEnd()) > width) {
            rows.push(row.trimEnd())
            row = ''
          }
          // A word that is too long by itself, or writing without spaces.
          while (wideAs(part.trimEnd()) > width) {
            const letters = [...part]
            let n = letters.length - 1
            while (n > 1 && wideAs(letters.slice(0, n).join('')) > width) n--
            if (n < 1) break
            rows.push(letters.slice(0, n).join(''))
            part = letters.slice(n).join('')
          }
          row += part
        }
        rows.push(row.trimEnd())
      }
      if (rows.length <= most) break
      if (size * 0.92 < least) {
        rows.length = most
        rows[most - 1] += '…'
        break
      }
    }
    const result = { rows, size, weight }
    fitted.set(key, result)
    return result
  }

  // What was not sung yet of a line whose words have times is pale.
  function write(context, { rows, size, weight }, x, top, alpha, sung) {
    context.font = `${weight} ${size}px ${FONT}`
    context.fillStyle = ink
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    let at = 0
    for (const [i, row] of rows.entries()) {
      const { part, next } = sungPart(row, sung ?? [], at)
      at = next
      paintSung(context, row, part, x, (done) => {
        context.globalAlpha = sung && !done ? alpha * 0.5 : alpha
        context.fillText(row, x, top + (i + 0.5) * size * 1.2)
      })
    }
    context.globalAlpha = 1
    return rows.length * size * 1.2
  }

  // What stays the same is drawn once.
  const still = document.createElement('canvas')
  still.width = w
  still.height = h
  const back = still.getContext('2d')
  back.fillStyle = colour
  back.fillRect(0, 0, w, h)
  if (picture) {
    const scale = Math.max(w / picture.width, h / picture.height)
    back.drawImage(picture, (w - picture.width * scale) / 2, (h - picture.height * scale) / 2, picture.width * scale, picture.height * scale)
    // So that the words can be read on any picture.
    back.fillStyle = '#00000080'
    back.fillRect(0, 0, w, h)
  }
  {
    const { x, y, width, size } = place.title
    const name = title && fit(back, title, size, width, 700, lines ? 1 : 2)
    const by = artist && fit(back, artist, size * 0.62, width, 400, 1)
    const height = (name ? name.rows.length * name.size * 1.2 : 0) + (by ? by.size * 1.2 : 0)
    let top = y - height / 2
    if (name) top += write(back, name, x, top, 1)
    if (by) write(back, by, x, top, 0.8)
  }

  function move(context, time) {
    context.fillStyle = context.strokeStyle = ink
    const { x, y, w: width, h: height, r } = place.motion
    const n = Math.min(look.bands.length / BANDS - 1, Math.max(0, Math.round(time * look.fps)))
    const level = (band) => look.bands[n * BANDS + band] / 255
    if (motion === 'wave') {
      const step = width / COLUMNS
      for (let i = 0; i < COLUMNS; i++) {
        const tall = Math.max(step * 0.6, look.wave[i] * height)
        const played = Math.max(0, Math.min(1, (time / seconds) * COLUMNS - i))
        context.globalAlpha = 0.3 + 0.7 * played
        context.fillRect(x + i * step, y - tall / 2, step * 0.6, tall)
      }
    } else if (motion === 'bars') {
      const step = width / BANDS
      context.globalAlpha = 0.9
      for (let i = 0; i < BANDS; i++) {
        const tall = Math.max(step * 0.12, level(i) * height)
        context.fillRect(x + i * step + step * 0.15, y + height / 2 - tall, step * 0.7, tall)
      }
    } else if (motion === 'ring') {
      const spokes = BANDS * 2
      context.save()
      context.translate(x, y)
      context.rotate(time * 0.4)
      context.lineWidth = place.u * 0.5
      context.globalAlpha = 0.5
      context.beginPath()
      context.arc(0, 0, r, 0, 2 * Math.PI)
      context.stroke()
      context.globalAlpha = 0.95
      context.lineWidth = place.u * 1
      context.lineCap = 'round'
      context.beginPath()
      for (let i = 0; i < spokes; i++) {
        // There and back, so that both ends of the row meet.
        const reach = r * (1.08 + 0.45 * level(i < BANDS ? i : spokes - 1 - i))
        const angle = (2 * Math.PI * i) / spokes
        context.moveTo(Math.cos(angle) * r * 1.08, Math.sin(angle) * r * 1.08)
        context.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach)
      }
      context.stroke()
      context.restore()
    }
    context.globalAlpha = 1
  }

  return (context, time) => {
    context.drawImage(still, 0, 0)
    move(context, time)
    if (!lines) return
    const { now, next, sung } = wordsAt(lines, time)
    const { x, y, width, size } = place.words
    const large = now && fit(context, now, size, width, 700, 3)
    const small = next && fit(context, next, size * 0.55, width, 400, 2)
    const height = large ? large.rows.length * large.size * 1.2 : size * 1.2
    // The present line stays in its place whatever follows it.
    if (large) write(context, large, x, y - height / 2, 1, sung)
    if (small) write(context, small, x, y + height / 2 + size * 0.3, 0.65)
  }
}

// Writing the file

const configOf = (codec, [width, height]) => ({
  codec, width, height, framerate: FPS, bitrate: Math.round(width * height * 3.5), latencyMode: 'quality',
  ...(codec.startsWith('avc1') && { avc: { format: 'avc' } }),
})

// Firefox takes several times as long for a picture with 'quality', which looks the same here. The file gets about a third larger.
const TRIED = 8
const SLOW_MS = 40

/** The same settings, or faster ones if this browser is slow with them. It tries the first pictures. */
async function quickEnough(work) {
  if (work.count <= 10 * TRIED) return work.config
  const from = performance.now()
  await encodePictures({ ...work, count: TRIED, onProgress: null })
  return performance.now() - from > TRIED * SLOW_MS ? { ...work.config, latencyMode: 'realtime' } : work.config
}

/** `count` pictures as packets in the order of decoding: `{ data: Blob, sizes, shown, keys, description }`. Closes all it opened. */
async function encodePictures({ config, count, canvas, paint, onProgress, signal }) {
  const blobs = [], sizes = [], shown = [], keys = []
  let some = [], description, error
  const encoder = new VideoEncoder({
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      // A Blob can lie on the disk.
      if (some.push(data) === 256) blobs.push(new Blob(some.splice(0)))
      sizes.push(data.length)
      shown.push(Math.round((chunk.timestamp * FPS) / 1e6))
      keys.push(chunk.type === 'key')
      description ??= metadata?.decoderConfig?.description
    },
    error(problem) { error = problem },
  })
  try {
    encoder.configure(config)
    for (let i = 0; i < count; i++) {
      paint(i / FPS)
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
      try {
        encoder.encode(frame, { keyFrame: i % (KEY_S * FPS) === 0 })
      } finally {
        frame.close()
      }
      do {
        await breathe()
        signal?.throwIfAborted()
        if (error) throw error
      } while (encoder.encodeQueueSize >= 4)
      onProgress?.((i + 1) / count)
    }
    await encoder.flush()
    signal?.throwIfAborted()
    if (error) throw error
    if (sizes.length !== count) throw Error(wording('The browser left out some pictures. Try again, or use another browser.', 'Some pictures are missing. Try exporting again.'))
    return { data: new Blob([...blobs, ...some]), sizes, shown, keys, description }
  } catch (problem) {
    signal?.throwIfAborted()
    throw error ?? problem
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

/** The best kind of file that this browser can write in every shape, or null. It is tried, because some only say that they can. */
export async function chooseFormat(sounds = available) {
  if (typeof VideoEncoder === 'undefined') return null
  const heard = await sounds()
  for (const { codecs, ...format } of FORMATS) {
    if (!heard.includes(format.sound)) continue
    for (const codec of codecs) {
      try {
        for (const size of Object.values(SHAPES)) {
          const config = configOf(codec, size)
          if (!(await VideoEncoder.isConfigSupported(config)).supported) throw Error('Not supported')
          const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] })
          canvas.getContext('2d').fillRect(0, 0, 1, 1)
          await encodePictures({ config, count: 1, canvas, paint() {} })
        }
        return { ...format, codec }
      } catch {
        // The next one may work.
      }
    }
  }
  return null
}

/** The pictures as `readFilm` of film-export.js describes those of a file. */
function filmOf({ sizes, shown, keys, description }, codec, [width, height]) {
  const seconds = sizes.length / FPS
  let end = 0
  const offsets = sizes.map((size) => (end += size) - size)
  if (!codec.startsWith('avc1')) {
    return {
      webm: true, seconds,
      track: {
        codec: codec === 'vp8' ? 'V_VP8' : 'V_VP9', frameNs: Math.round(1e9 / FPS),
        video: Uint8Array.of(0xb0, 0x82, width >> 8, width, 0xba, 0x82, height >> 8, height),
      },
      frames: sizes.map((size, i) => ({ time: (shown[i] * 1000) / FPS, offset: offsets[i], end: offsets[i] + size, key: keys[i], flags: 0 })),
    }
  }
  if (!description) throw Error('The video has no instructions for decoding the pictures.')
  const avcC = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description)
  const entry = box('avc1', zeros(6), word(1), zeros(16), word(width), word(height), uint(0x480000), uint(0x480000), uint(0), word(1), zeros(32),
    word(24), word(0xffff), box('avcC', avcC))
  const step = 512
  // Some encoders give pictures in another order than they are shown.
  const late = shown.reduce((most, n, i) => Math.max(most, i - n), 0)
  return {
    seconds,
    track: {
      kind: 'vide', scale: FPS * step, description: full('stsd', uint(1), entry),
      shape: join(uint(65536), zeros(12), uint(65536), zeros(12), uint(0x40000000), uint(width * 65536), uint(height * 65536)),
      edits: [{ start: late * step, length: seconds }],
      samples: { offsets, sizes, times: sizes.map((_, i) => i * step), delays: shown.map((n, i) => (n - i + late) * step), sync: keys, end: sizes.length * step },
    },
  }
}

/**
 * The video as a file. `sound` is an M4A or Opus file of `seconds`, `format` comes from `chooseFormat`, and `paint(context, seconds)`
 * draws. The picture is as long as the sound.
 */
export async function makeVideo({ size, seconds, sound, format, paint, tags, onProgress = () => {}, signal }) {
  signal?.throwIfAborted()
  const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] })
  const context = canvas.getContext('2d', { alpha: false })
  const count = Math.max(1, Math.ceil(seconds * FPS - 1e-6))
  const work = { config: configOf(format.codec, size), count, canvas, paint: (time) => paint(context, time), onProgress, signal }
  const config = await quickEnough(work)
  const pictures = await encodePictures({ ...work, config })
  return filmFile({ file: pictures.data, film: filmOf(pictures, format.codec, size), sound, start: 0, tags, signal })
}

// The panel

/** A picture that is no larger than a video can use. */
async function readPicture(file) {
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw Error(`“${file.name}” is not a picture Bloodline can read.`)
  }
  const scale = Math.min(1, 1920 / Math.min(image.width, image.height), 4096 / Math.max(image.width, image.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) })
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas
}

const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
const KEY = 'songVideo'
const MOTIONS = ['wave', 'bars', 'ring', 'none']

/**
 * The mix behind the panel. `make()` begins it, also again after a failure, and `ready(answer)` or `failed(error)` tells the end.
 * `close()` stops it. Nothing begins and nothing is told after that.
 */
export function createSound({ start, stop, ready, failed }) {
  let closed = false, running = false, answer = null
  return {
    get answer() { return answer },
    async make() {
      if (closed || running || answer) return
      running = true
      try {
        const made = await start()
        if (!closed) ready(answer = made)
      } catch (error) {
        if (!closed) failed(error)
      } finally {
        running = false
      }
    },
    close() {
      closed = true
      if (running) stop()
    },
  }
}

/**
 * `info` is what `app_song_video` says. `start(settings, progress)` mixes the song and gives `{ sound, seconds, look, missing }`, and
 * `stop()` ends that. `playhead()` is `{ position, playing }`.
 */
export async function openSongVideo({ info, omissions, start, stop, playhead, settings, download, fileName }) {
  if (document.getElementById('song-video')) return
  const panel = document.createElement('dialog')
  panel.id = 'song-video'
  panel.setAttribute('aria-labelledby', 'song-video-title')
  panel.innerHTML = `
    <style>
    #song-video { zoom:var(--size,1); box-sizing:border-box; width:min(760px,94vw); padding:18px; color:var(--text);
      background:var(--field); border:1px solid var(--detail-rule); font:14px/1.5 system-ui,sans-serif }
    #song-video::backdrop { background:#16161640 }
    #song-video :is(header,footer) { display:flex; align-items:center; justify-content:space-between; gap:10px }
    #song-video h2 { font-size:17px; margin:0 }
    #song-video .body { display:flex; flex-wrap:wrap; gap:18px; margin:14px 0 }
    #song-video figure { flex:1 1 300px; margin:0; height:300px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px }
    #song-video canvas { max-width:100%; min-height:0; max-height:270px }
    #song-video fieldset { flex:1 1 300px; border:0; padding:0; margin:0; min-width:0; display:grid; grid-template-columns:auto 1fr; gap:9px 12px; align-items:center; align-content:start }
    #song-video :is(button,input,select) { font:inherit; color:inherit; border:1px solid var(--button-edge); padding:5px 9px; background:var(--white); min-width:0; box-sizing:border-box }
    #song-video button { cursor:pointer; background:var(--button) }
    #song-video button:hover { background:var(--button-hover) }
    #song-video :disabled { opacity:.6; cursor:default }
    #song-video :focus-visible { outline:2px solid var(--on-ink); outline-offset:1px }
    #song-video .save:not(:disabled) { background:var(--on); color:var(--white-ink) }
    #song-video input[type=color] { padding:2px; width:52px; height:32px }
    #song-video input[type=checkbox] { width:20px; height:20px; margin:0 }
    #song-video .row { display:flex; flex-wrap:wrap; gap:8px; align-items:center }
    #song-video .hint { grid-column:1 / 3 }
    </style>
    <header><h2 id="song-video-title">Video for posting</h2><button class="close">Close</button></header>
    <div class="body">
      <figure><canvas role="img"></canvas><figcaption></figcaption></figure>
      <fieldset>
        <div class="omissions" style="grid-column:1 / 3"></div>
        <label for="song-video-shape">Shape</label><select id="song-video-shape">
          <option value="wide">Wide, 16:9</option><option value="square">Square, 1:1</option><option value="tall">Tall, 9:16</option></select>
        <label for="song-video-colour">Background</label><span class="row"><input type="color" id="song-video-colour">
          <button class="picture">Picture…</button><button class="plain" hidden>Remove picture</button><input type="file" accept="image/*" hidden></span>
        <label for="song-video-name">Title</label><input id="song-video-name" maxlength="120">
        <label for="song-video-artist">Artist</label><input id="song-video-artist" maxlength="120">
        <label for="song-video-motion">What moves</label><select id="song-video-motion">
          <option value="wave">The wave of the song</option><option value="bars">Bars of the spectrum</option><option value="ring">A turning ring</option><option value="none">Nothing</option></select>
        <label for="song-video-lyrics">With the lyrics</label><input type="checkbox" id="song-video-lyrics">
        <span class="hint" hidden>Lyrics need times. Set them in the panel Lyrics.</span>
      </fieldset>
    </div>
    <footer><span role="status"></span><button class="save" disabled>Make video</button></footer>`
  const get = (selector) => panel.querySelector(selector)
  const field = (name) => get(`#song-video-${name}`)
  const [canvas, status, save, controls, picker] = ['canvas', '[role=status]', '.save', 'fieldset', '[type=file]'].map(get)
  const say = (text) => { status.textContent = text }
  const kept = settings.get(KEY) ?? {}
  let picture = null, format = null, look = null, seconds = info.seconds, job = null, closeSound = () => {}
  let paint = null, drawn = -1

  field('shape').value = SHAPES[kept.shape] ? kept.shape : 'wide'
  field('motion').value = MOTIONS.includes(kept.motion) ? kept.motion : 'wave'
  field('colour').value = /^#[0-9a-f]{6}$/.test(kept.colour) ? kept.colour : '#24344d'
  field('name').value = info.name
  field('artist').value = info.artist
  field('lyrics').checked = info.lines.length > 0
  field('lyrics').disabled = !info.lines.length
  get('.hint').hidden = info.lines.length > 0

  const scene = () => ({
    colour: field('colour').value, picture, title: field('name').value.trim(), artist: field('artist').value.trim(), motion: field('motion').value,
    lines: field('lyrics').checked ? info.lines : null, look, seconds,
  })

  function preview() {
    const { position, playing } = playhead()
    const at = Math.min(playing ? position : info.at, seconds)
    if (at === drawn) return
    drawn = at
    paint(canvas.getContext('2d'), at)
    const text = `Picture at ${clock(at)}`
    get('figcaption').textContent = text
    canvas.setAttribute('aria-label', text)
  }

  function change() {
    const shape = field('shape').value
    settings.set(KEY, { shape, motion: field('motion').value, colour: field('colour').value })
    const [w, h] = SHAPES[shape].map((n) => n / 2)
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    paint = createPainter(w, h, scene())
    drawn = -1
    preview()
  }

  controls.oninput = (event) => { if (event.target !== picker) change() }
  get('.picture').onclick = () => picker.click()
  get('.plain').onclick = () => {
    picture = null
    get('.plain').hidden = true
    change()
  }
  picker.onchange = async () => {
    const [file] = picker.files
    picker.value = ''
    if (!file) return
    try {
      picture = await readPicture(file)
      get('.plain').hidden = false
      change()
    } catch (error) {
      say(error.message)
    }
  }
  get('.close').onclick = () => panel.close()

  document.body.append(panel)
  panel.showModal()
  change()
  const timer = setInterval(preview, 100)
  panel.onclose = () => {
    clearInterval(timer)
    job?.abort()
    closeSound()
    panel.remove()
  }

  say('Looking at what Bloodline can write…')
  format = await chooseFormat()
  if (!panel.open) return
  if (!format) return say(wording('This browser cannot write a video with sound. Try a current Chrome, Edge or Safari.', 'Video with sound is unavailable. Export the audio separately.'))
  const ready = `Ready to make ${format.extension === 'mp4' ? 'an MP4 file' : 'a WebM file'}.`

  // The preview needs the sound too, so it is made at once and kept until the panel closes. Nobody can make a video before it is
  // there, so what it says about missing files is always read first.
  let silent = ''
  const include = showOmissions(get('.omissions'), omissions)
  const prepare = () => createSound({
    start: () => start({ include_marked: include.checked, name: info.name || 'Untitled', format: format.sound, bitrate: SOUND_BITRATE, look: FPS }, (part, stage) => { if (panel.open) say(`${stage} ${Math.round(part * 100)}%`) }),
    stop,
    ready(answer) {
      look = answer.look
      seconds = answer.seconds
      silent = answer.missing ? `${answer.missing} missing audio ${answer.missing === 1 ? 'file is' : 'files are'} silent.` : ''
      change()
      say(silent || ready)
      save.textContent = 'Make video'
      save.disabled = false
    },
    failed(error) {
      say(error.message)
      save.textContent = 'Try again'
      save.disabled = false
    },
  })
  let sound = prepare()
  closeSound = () => sound.close()
  include.onchange = () => {
    sound.close()
    save.disabled = true
    look = null
    sound = prepare()
    sound.make()
  }
  sound.make()

  save.onclick = async () => {
    if (job) return job.abort()
    if (!sound.answer) {
      save.disabled = true
      return sound.make()
    }
    job = new AbortController()
    const { signal } = job
    controls.disabled = true
    save.textContent = 'Stop'
    try {
      const { title, artist } = scene()
      const size = SHAPES[field('shape').value]
      const file = await makeVideo({
        size, seconds, sound: sound.answer.sound, format, paint: createPainter(...size, scene()), tags: { title, artist }, signal,
        onProgress: (part) => say(`Making the pictures… ${Math.round(part * 100)}%`),
      })
      const name = `${fileName(title || info.name)}.${format.extension}`
      download(file, name)
      say(`Saved ${(file.size / 1e6).toFixed(1)} MB. Check your downloads for ${name}.${silent && ` ${silent}`}`)
    } catch (error) {
      say(signal.aborted ? 'Stopped. No file was made.' : error.message)
    } finally {
      job = null
      controls.disabled = false
      save.textContent = 'Make video'
    }
  }
}
