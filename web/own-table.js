// "Own table…" of the wavetable: reads the file, keeps the table that the app makes of it, and saves one as WAV.
import { lend, pull } from './wasm.js'

// `OWN_WAVE` and `OWN_MOST` in synth/own_table.blood, and `OWN_TABLE_RATE` in catalog/wavetable.blood.
const WAVE = 2048
const MOST = 256
export const TABLE_RATE = 65535
// The app uses only the first minute.
const LONGEST_S = 61
// What other synths write into a WAV file of tables.
const FILE_RATE = 44100
// How a wave is heard: turns of `HEARD_FRAMES` frames in app/own_table_look.blood at the pitch of C3, for three quarters of a second.
const HEARD_RATE = 66976
const HEARD_TURNS = 98

/**
 * What the header of a WAV file says: `rate`, and `wave`, the length of its waves if it is a table, else 0. That is so if it has
 * a "clm " note, or is a whole number of waves of the usual length and no more than a table holds. Null for any other file.
 */
export async function readTable(file) {
  const read = async (at, size) => new DataView(await file.slice(at, at + size).arrayBuffer())
  const text = (view, at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3))
  if (file.size < 12) return null
  const head = await read(0, 12)
  if (text(head, 0) !== 'RIFF' || text(head, 8) !== 'WAVE') return null
  let [rate, frameBytes, bytes, note] = [0, 0, 0, 0]
  // A file of nothing but tiny chunks ends here too.
  for (let at = 12, n = 0; at + 8 <= file.size && n < 200; n++) {
    const chunk = await read(at, 40)
    const name = text(chunk, 0)
    const size = Math.min(chunk.getUint32(4, true), file.size - at - 8)
    if (name === 'fmt ' && size >= 16) {
      rate = chunk.getUint32(12, true)
      frameBytes = chunk.getUint16(20, true)
    } else if (name === 'data' && !bytes) bytes = size
    else if (name === 'clm ') {
      const words = new TextDecoder('latin1').decode(chunk).slice(8, 8 + size)
      note = Number(/^<!>(\d+)/.exec(words)?.[1] ?? 0)
    }
    at += 8 + size + (size % 2)
  }
  if (!rate || !frameBytes || !bytes) return null
  const frames = Math.floor(bytes / frameBytes)
  if (note >= 16 && note <= 65536 && frames >= note) return { rate, wave: note }
  return { rate, wave: frames % WAVE === 0 && frames <= MOST * WAVE ? WAVE : 0 }
}

/** A table as a WAV file with the note that other synths read, in floating point so that it comes back exactly. */
export function tableFile(waves) {
  const note = `<!>${WAVE} 00000000 wavetable`
  const size = note.length + (note.length % 2)
  const view = new DataView(new ArrayBuffer(12 + 26 + 12 + 8 + size + 8 + 4 * waves.length))
  let at = 0
  const text = (words) => { for (const c of words) view.setUint8(at++, c.charCodeAt(0)) }
  const word = (x) => { view.setUint32(at, x, true); at += 4 }
  const half = (x) => { view.setUint16(at, x, true); at += 2 }
  text('RIFF')
  word(view.byteLength - 8)
  text('WAVEfmt ')
  word(18)
  half(3)
  half(1)
  word(FILE_RATE)
  word(4 * FILE_RATE)
  half(4)
  half(32)
  half(0)
  text('fact')
  word(4)
  word(waves.length)
  text('clm ')
  word(note.length)
  text(note)
  at += note.length % 2
  text('data')
  word(4 * waves.length)
  for (const x of waves) { view.setFloat32(at, x, true); at += 4 }
  return new Blob([view], { type: 'audio/wav' })
}

const mono = (channels) => (channels.length === 1 ? channels[0] : channels[0].map((x, i) => (x + channels[1][i]) / 2))

/**
 * `ui()` is the app. `decodeAt(file, rate)` reads a WAV file, `decode(file)` any other, `pick()` resolves to a file or null, `read(id)`
 * to a recording of the song and `keep(id, sample)` stores one. `download(blob, name)` saves a file, `report(text)` tells what went wrong.
 * `preview()` plays what `sample` gives, and `select()` has it ask again what to play.
 */
export function createOwnTables({ ui, pick, decode, decodeAt, read, keep, download, report, preview, select }) {
  const waiting = new Set()
  // The wave that is heard. Each time it gets another id between -3 and -2, so that the preview loads it again.
  let heard = null
  let times = 0

  function hear() {
    const { exports: x, handle } = ui()
    const turn = pull(x, Float32Array, (ptr, n) => x.app_table_wave(handle, ptr, n))
    if (!turn.length) return
    const sound = new Float32Array(turn.length * HEARD_TURNS)
    for (let at = 0; at < sound.length; at += turn.length) sound.set(turn, at)
    times = (times + 1) % 1000
    heard = { id: -3 + (times + 1) / 1002, sample: { rate: HEARD_RATE, channels: [sound] } }
    select()
    preview().play()
  }

  async function open(file) {
    const { exports: x, handle } = ui()
    try {
      const table = await readTable(file)
      const sound = (table && await decodeAt(file, table.rate).catch(() => null)) || await decode(file)
      // Only a file that was read as it is still has waves of that length.
      const wave = table && sound.rate === table.rate ? table.wave : 0
      const rate = wave ? FILE_RATE : sound.rate
      const channels = sound.channels.map((data) => data.subarray(0, wave ? 65536 * MOST : Math.ceil(LONGEST_S * rate)))
      const name = file.name.replace(/\.[^.]+$/, '') || file.name
      lend(x, [new TextEncoder().encode(name), mono(channels)], (ptr, n, data, m) => x.app_table_sound(handle, ptr, n, rate, wave, data, m))
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      report(`${file.name} could not be opened: ${error.message}`)
    }
    ui().wake()
  }

  // Picture of a table that came with the song.
  async function show(id) {
    if (waiting.has(id)) return
    waiting.add(id)
    try {
      const { exports: x, handle } = ui()
      const sample = await read(id)
      if (sample && lend(x, [sample.channels[0]], (ptr, n) => x.app_table_picture(handle, id, ptr, n))) ui().wake()
    } finally {
      waiting.delete(id)
    }
  }

  return {
    open,

    /** Does what the app asks for: 0 for a file, a sample for keeping the table just made, a negative one for its picture. */
    async perform(id) {
      if (id < 0) return show(-id)
      if (!id) {
        const file = await pick()
        return file ? open(file) : undefined
      }
      const { exports: x, handle } = ui()
      const waves = pull(x, Float32Array, (ptr, n) => x.app_table_made(handle, id, ptr, n))
      if (waves.length) await keep(id, { rate: x.app_table_rate(handle, id) || TABLE_RATE, channels: [waves] })
    },

    /** Saves a sample as WAV. With 0 it plays the wave that the panel has chosen. */
    async save(id) {
      if (!id) return hear()
      const { exports: x, handle } = ui()
      const sample = await read(id)
      if (!sample) return report('The audio of this table is not here.')
      const name = new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_table_name(handle, id, ptr, n)))
      download(tableFile(sample.channels[0]), `${name.replace(/[\\/:*?"<>|]/g, '_') || 'Table'}.wav`)
    },

    playing: () => heard?.id ?? 0,
    sample: (id) => (heard && id === heard.id ? heard.sample : undefined),

    /** Takes note that the preview began or ended. True if it played a wave. */
    onPreview(id, playing) {
      if (!(id > -3 && id < -2)) return false
      if (!playing && id === heard?.id) {
        heard = null
        select()
      }
      return true
    },

    /** Whether this drop is a single audio file over the panel of a wavetable. Call it before the event ends. */
    takes(files, [px, py]) {
      const { exports: x, handle } = ui()
      return files.length === 1 && /\.(wav|wave|aiff?|flac|mp3|ogg|m4a|opus)$/i.test(files[0].name) && !!x.app_table_over(handle, px, py)
    },
  }
}
