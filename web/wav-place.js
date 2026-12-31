// The frame of WAV and AIFF files, and what lets them find their place in a song: the time where the sound begins, the tempo,
// the named parts as markers and, for a loop, its ends and its root note. A field is left out if it is not known.
import { join } from './file-tags.js'
import { signatureOf } from './plugin-clock.js'

const BEXT_BYTES = 602
// Sizes in WAV and AIFF files have 32 bits.
const MOST = 0xffffffff
// Middle C, for a loop whose key nobody has named.
const MIDDLE_C = 60
const ONE_SHOT = 1
const HAS_ROOT = 2
const STRETCHES = 4
const LONGEST_NAME = 255
const LOOP_ENDS = ['Loop start', 'Loop end']

const none = new Uint8Array(0)
const utf8 = (text) => new TextEncoder().encode(text)
const plain = (text) => text.replace(/\p{Cc}/gu, ' ')

/** Matches `to_frame` in engine/plan.blood, so that places land on the engine's exact clip frames. */
export function toFrame(seconds, rate) {
  return Math.floor(seconds * rate + 0.5001)
}

/** So many bytes, which `fill(view, text)` writes to. */
function bytes(size, fill) {
  const view = new DataView(new ArrayBuffer(size))
  fill(view, (at, word) => new Uint8Array(view.buffer).set(utf8(word), at))
  return new Uint8Array(view.buffer)
}

function chunk(name, data, big = false) {
  const head = bytes(8, (view, text) => {
    text(0, name)
    view.setUint32(4, data.length, !big)
  })
  return join(head, data, new Uint8Array(data.length % 2))
}

/** As much of a text as fits, without half a character at its end. */
function fitting(text, size) {
  const out = new Uint8Array(size)
  return out.subarray(0, new TextEncoder().encodeInto(plain(text), out).written)
}

/**
 * All that a WAV file has in front of its audio, whose `size` is in bytes. With `frames`, 32 bits get the long form for floats.
 * `before` holds chunks that come before the audio, and `after` is the size of those behind it. More than 4 GB makes it RF64.
 */
export function wavHead({ rate, channels = 2, bits, code = bits === 32 ? 3 : 1, size, frames, before = none, after = 0 }) {
  const frameBytes = (channels * bits) / 8
  const long = code === 3 && frames !== undefined
  const format = chunk('fmt ', bytes(long ? 18 : 16, (view) => {
    view.setUint16(0, code, true)
    view.setUint16(2, channels, true)
    view.setUint32(4, rate, true)
    view.setUint32(8, rate * frameBytes, true)
    view.setUint16(12, frameBytes, true)
    view.setUint16(14, bits, true)
  }))
  const fact = long ? chunk('fact', bytes(4, (view) => view.setUint32(0, frames, true))) : none
  let whole = 4 + format.length + fact.length + before.length + 8 + size + after
  const large = whole >= MOST
  let sizes = none
  if (large) {
    whole += 36
    sizes = chunk('ds64', bytes(28, (view) => {
      view.setBigUint64(0, BigInt(whole), true)
      view.setBigUint64(8, BigInt(size), true)
      view.setBigUint64(16, BigInt(size / frameBytes), true)
    }))
  }
  const start = bytes(12, (view, text) => {
    text(0, large ? 'RF64' : 'RIFF')
    view.setUint32(4, large ? MOST : whole, true)
    text(8, 'WAVE')
  })
  const audio = bytes(8, (view, text) => {
    text(0, 'data')
    view.setUint32(4, large ? MOST : size, true)
  })
  return join(start, sizes, format, fact, before, audio)
}

/**
 * Turns the parts of a WAV file of `encodeWav` into those of an AIFF file with the same sound, whose bytes come the other way
 * round. Changes the audio in place. `extra` holds chunks that go behind it.
 */
export function toAiff([, ...audio], { rate, bits, channels = 2, frames, extra = none }) {
  const width = bits / 8
  const size = frames * channels * width
  const float = bits === 32
  const common = bytes(float ? 24 : 18, (view, text) => {
    view.setUint16(0, channels)
    view.setUint32(2, frames)
    view.setUint16(6, bits)
    // The rate as a float of 80 bits.
    const power = Math.floor(Math.log2(rate))
    view.setUint16(8, 16383 + power)
    view.setBigUint64(10, BigInt(rate) << BigInt(63 - power))
    if (float) text(18, 'fl32')
  })
  // Only AIFF-C has floats, and asks for the date of its version.
  const version = float ? chunk('FVER', Uint8Array.of(0xa2, 0x80, 0x51, 0x40), true) : none
  const comm = chunk('COMM', common, true)
  const whole = 4 + version.length + comm.length + 16 + size + (size % 2) + extra.length
  if (whole > MOST) throw Error('The arrangement is too long for an AIFF file. Choose WAV.')
  const start = bytes(12, (view, text) => {
    text(0, 'FORM')
    view.setUint32(4, whole)
    text(8, float ? 'AIFC' : 'AIFF')
  })
  const sound = bytes(16, (view, text) => {
    text(0, 'SSND')
    view.setUint32(4, 8 + size)
  })
  for (const part of audio) {
    // The byte that makes an odd size even stays as it is.
    for (let at = 0; at + width <= part.length; at += width) {
      for (let a = at, b = at + width - 1; a < b; a++, b--) [part[a], part[b]] = [part[b], part[a]]
    }
  }
  return [join(start, version, comm, sound), ...audio, ...(extra.length ? [extra] : [])]
}

/** The named parts { name, s } that begin within a file, as { name, frame } from its first frame on. */
function within(markers, { rate, start, frames }) {
  return markers.map(({ name, s }) => ({ name: plain(name), frame: toFrame(s, rate) - start }))
    .filter(({ frame }) => frame >= 0 && frame < frames)
}

/** The note of a key such as F#m, next to middle C, or null. */
function rootOf(key) {
  const [, letter, sign] = /^([A-G])([#b]?)m?$/.exec(key ?? '') ?? []
  if (!letter) return null
  const tone = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0)
  return MIDDLE_C + ((tone + 12) % 12)
}

/** The `bext` chunk: a title, and the frame of the song where the file begins. Always of the same size. */
export function broadcast(title, start) {
  return chunk('bext', bytes(BEXT_BYTES, (view, text) => {
    new Uint8Array(view.buffer).set(fitting(title, 256))
    text(256, 'Bloodline')
    // The date stays empty, so that the same song always gives the same file.
    view.setBigUint64(338, BigInt(start), true)
    view.setUint16(346, 1, true)
  }))
}

/**
 * The chunks behind the audio of a WAV file that begins at frame `start` of the song: `markers` { name, s } in seconds of the
 * song, the tempo with the first signature of the plan, and for a `loop` its ends and the root of its `key`. A `loop` that is only a
 * part of the file is { start, end } in frames, without the end itself. `loops` are more of these, each with its `kind` (0 forward,
 * 1 back and forth, 2 backward) and how many `times` it plays, 0 for ever. `note` is a root that is known by its MIDI number.
 */
export function wavPlace({ rate, start, frames, markers = [], bpm = 0, signature = 4, key = '', loop = false, loops = [], note }) {
  const parts = within(markers, { rate, start, frames })
  const root = note ?? (loop ? rootOf(key) : null)
  const chunks = []
  if (parts.length) {
    chunks.push(chunk('cue ', bytes(4 + 24 * parts.length, (view, text) => {
      view.setUint32(0, parts.length, true)
      parts.forEach(({ frame }, i) => {
        const at = 4 + 24 * i
        view.setUint32(at, i + 1, true)
        view.setUint32(at + 4, frame, true)
        text(at + 8, 'data')
        view.setUint32(at + 20, frame, true)
      })
    })))
    const labels = parts.map(({ name }, i) => {
      const number = bytes(4, (view) => view.setUint32(0, i + 1, true))
      return chunk('labl', join(number, utf8(name + '\0')))
    })
    chunks.push(chunk('LIST', join(utf8('adtl'), ...labels)))
  }
  const all = [...(loop ? [{ start: loop.start ?? 0, end: loop.end ?? frames }] : []), ...loops]
  if (all.length || note !== undefined) {
    chunks.push(chunk('smpl', bytes(36 + 24 * all.length, (view) => {
      view.setUint32(8, Math.round(1e9 / rate), true)
      view.setUint32(12, root ?? MIDDLE_C, true)
      view.setUint32(28, all.length, true)
      all.forEach(({ start, end, kind = 0, times = 0 }, i) => {
        const at = 36 + 24 * i
        // Up to and with its last frame.
        ;[i, kind, start, end - 1, 0, times].forEach((value, word) => view.setUint32(at + 4 * word, value, true))
      })
    })))
  }
  if (bpm > 0) {
    chunks.push(chunk('acid', bytes(24, (view) => {
      // Only a loop asks other programs to stretch it.
      view.setUint32(0, loop === true ? STRETCHES | (root === null ? 0 : HAS_ROOT) : ONE_SHOT, true)
      view.setUint16(4, root ?? MIDDLE_C, true)
      view.setUint32(12, Math.round((frames / rate) * (bpm / 60)), true)
      const { count, value } = signatureOf(signature)
      view.setUint16(16, value, true)
      view.setUint16(18, count, true)
      view.setFloat32(20, bpm, true)
    })))
  }
  return join(...chunks)
}

/** The same for AIFF, which holds only the named parts, the ends of a loop and its root. */
export function aiffPlace({ rate, start, frames, markers = [], key = '', loop = false, note }) {
  const parts = within(markers, { rate, start, frames })
  const ends = parts.length + 1
  if (loop) parts.push({ name: LOOP_ENDS[0], frame: loop.start ?? 0 }, { name: LOOP_ENDS[1], frame: loop.end ?? frames })
  if (!parts.length && note === undefined) return none
  const marks = parts.map(({ name, frame }, i) => {
    const letters = fitting(name, LONGEST_NAME)
    return join(bytes(7, (view) => {
      view.setUint16(0, i + 1)
      view.setUint32(2, frame)
      view.setUint8(6, letters.length)
    }), letters, new Uint8Array((letters.length + 1) % 2))
  })
  const list = chunk('MARK', join(bytes(2, (view) => view.setUint16(0, parts.length)), ...marks), true)
  if (!loop && note === undefined) return list
  const instrument = bytes(20, (view) => {
    view.setUint8(0, note ?? rootOf(key) ?? MIDDLE_C)
    view.setUint8(3, 127)
    view.setUint8(4, 1)
    view.setUint8(5, 127)
    if (!loop) return
    // Round and round, from the first of its marks to the second.
    view.setUint16(8, 1)
    view.setUint16(10, ends)
    view.setUint16(12, ends + 1)
  })
  return join(list, chunk('INST', instrument, true))
}
