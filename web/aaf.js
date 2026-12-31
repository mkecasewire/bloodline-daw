// AAF sessions. The app reads the lists of the file (`aaf/`) and names the parts that it needs, so a session of many gigabytes
// never lies in memory as a whole. Here those parts and the recordings are read, inside the file or beside it.

import { monoFiles } from './wav.js'

// Lists lie in many small parts close together, so a stretch of the file is read at once.
const STRETCH = 2 ** 20

export const isAaf = (name) => /\.aaf$/i.test(name)

const gone = () => Error('The session can no longer be opened')

async function bytesOf(blob) {
  try {
    return new Uint8Array(await blob.arrayBuffer())
  } catch (error) {
    throw error instanceof RangeError ? error : gone()
  }
}

/** The parts of a file in a row. `wants` has the place and the length of each. */
async function partsOf(file, wants) {
  let total = 0
  for (let i = 1; i < wants.length; i += 2) total += wants[i]
  const out = new Uint8Array(total)
  let held = new Uint8Array(0)
  let from = 0
  let at = 0
  for (let i = 0; i < wants.length; i += 2) {
    const [place, length] = [wants[i], wants[i + 1]]
    if (place < from || place + length > from + held.length) {
      from = place
      held = await bytesOf(file.slice(place, place + Math.max(length, STRETCH)))
      if (held.length < length) throw gone()
    }
    out.set(held.subarray(place - from, place - from + length), at)
    at += length
  }
  return out
}

/** Puts the head of a WAV file in front of plain samples. */
function withHead(blob, { rate, channels, bits }) {
  const wide = Math.ceil(bits / 8)
  const head = new DataView(new ArrayBuffer(44))
  const word = (at, text) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF')
  head.setUint32(4, Math.min(36 + blob.size, 0xffffffff), true)
  word(8, 'WAVEfmt ')
  head.setUint32(16, 16, true)
  head.setUint16(20, 1, true)
  head.setUint16(22, channels, true)
  head.setUint32(24, Math.round(rate), true)
  head.setUint32(28, Math.min(Math.round(rate) * channels * wide, 0xffffffff), true)
  head.setUint16(32, channels * wide, true)
  head.setUint16(34, 8 * wide, true)
  word(36, 'data')
  head.setUint32(40, Math.min(blob.size, 0xffffffff), true)
  return new Blob([head, blob])
}

// By name, without regard to capitals. A session may name a recording without the ending of its file.
const bare = (name) => name.toLowerCase().replace(/\.[^.]*$/, '')

/**
 * Opens the one session among `files`; the others may be its recordings. Every Error it throws has a message for the user.
 * `read` gives a recording as `{ sample, lost }`, `lost` 1 if one of its sides is missing, or nothing if it cannot be read.
 */
export function openAaf(files) {
  const sessions = files.filter((file) => isAaf(file.name))
  if (sessions.length !== 1) throw Error(sessions.length ? 'Open one AAF session at a time.' : 'Choose an AAF session (.aaf).')
  const [file] = sessions
  const known = new Map()
  const add = (more) => {
    for (const x of more) {
      if (isAaf(x.name)) continue
      known.set(x.name.toLowerCase(), x)
      if (!known.has(bare(x.name))) known.set(bare(x.name), x)
    }
  }
  add(files)
  const find = (name) => known.get(name.toLowerCase()) ?? known.get(bare(name))

  async function open(part, decode) {
    let blob = part.file ? find(part.file) : undefined
    if (part.spans.length) {
      blob = new Blob(part.spans.map(({ at, len }) => file.slice(at, at + len)))
      const head = new TextDecoder('latin1').decode(await bytesOf(blob.slice(0, 4)))
      if (!['RIFF', 'RF64', 'FORM'].includes(head)) {
        if (!part.bits || !part.rate) return
        blob = withHead(blob, part)
      }
    }
    if (!blob) return
    try {
      if (part.pick >= 0) {
        // The decoder mixes more than two channels, so one of them is taken out of a plain WAV or AIFF file before.
        const bytes = await blob.arrayBuffer()
        let at = 0
        for await (const one of monoFiles(bytes)) {
          if (one === bytes) break
          if (at++ === part.pick) return await decode(new Blob([one]))
        }
        if (at) return
      }
      // Packed audio is taken apart by the decoder.
      const { rate, channels, sides = channels.length, picked } = await decode(blob, part.pick)
      if (part.pick < 0 || picked) return { rate, channels }
      if (sides > 2) return
      // Another file of that name may have fewer channels.
      return channels[part.pick] && { rate, channels: [channels[part.pick]] }
    } catch (error) {
      // One damaged recording does not cost the rest.
      if (error instanceof RangeError || error instanceof WebAssembly.RuntimeError) throw error
    }
  }

  return {
    name: file.name.replace(/\.aaf$/i, ''), size: file.size, add,
    parts: (wants) => partsOf(file, wants),
    count(sounds) {
      const names = [...new Set(sounds.flatMap(({ parts }) => parts.map((part) => part.file)).filter(Boolean))]
      return { count: names.length, missing: names.filter((name) => !find(name)).length }
    },
    async read({ parts }, decode) {
      const [left, right] = [await open(parts[0], decode), parts[1] && await open(parts[1], decode)]
      if (parts.length === 1) return left && { sample: left, lost: 0 }
      if (!left && !right) return
      // Both sides must have the same length and rate. A missing one stays silent.
      const rate = (left ?? right).rate
      const sides = [left, right].map((x) => (x?.rate === rate ? x.channels[0] : undefined))
      const length = Math.max(...sides.map((x) => x?.length ?? 0))
      const channels = sides.map((x) => {
        const out = new Float32Array(length)
        if (x) out.set(x)
        return out
      })
      return { sample: { rate, channels }, lost: sides.every(Boolean) ? 0 : 1 }
    },
  }
}
