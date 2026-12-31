// Renoise shares DAWproject's bounded, CRC-checked ZIP reader and staged sample decoder.
import { indexDawproject, readDawprojectEntry } from './dawproject-import.js'

export const isRenoise = file => /\.xrns$/i.test(file.name)

/** Frames per second of a FLAC or WAV file, 0 if it does not say. Loops count in these, but decoding changes the rate. */
export function renoiseRate(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at) => (at + 4 <= bytes.length ? view.getUint32(at) : 0)
  if (word(0) === 0x664c6143) return word(18) >>> 12
  if (word(0) !== 0x52494646) return 0
  for (let at = 12; at + 16 <= bytes.length; ) {
    if (word(at) === 0x666d7420) return view.getUint32(at + 12, true)
    const size = view.getUint32(at + 4, true)
    at += 8 + size + (size % 2)
  }
  return 0
}

export async function openRenoisePreview(blob, signal) {
  if (blob.size > 2 ** 30) throw Error('This Renoise archive is larger than 1 GB.')
  try {
    const archive = await indexDawproject(blob)
    const xml = archive.entries.get('Song.xml')
    if (!xml) throw Error('This Renoise archive has no Song.xml.')
    const projectBytes = await readDawprojectEntry(blob, xml, 16 * 1024 * 1024, signal)
    const entries = new Map()
    let size = 0
    for (const entry of archive.entries.values()) {
      const slot = /^SampleData\/Instrument(\d+)[^/]*\/Sample(\d+)[^/]*\.(?:flac|wav)$/i.exec(entry.path)
      if (!slot) continue
      size += entry.size
      if (size > 2 ** 30 || entry.size > 256 * 1024 * 1024) throw Error('The Renoise samples are too large to open.')
      const key = `Instrument ${Number(slot[1])} / Sample ${Number(slot[2])}`
      if (entries.has(key)) throw Error('Two recordings use the same Renoise sample slot.')
      entries.set(key, entry)
    }
    return { name: blob.name.replace(/\.xrns$/i, '.xrns'), entries, projectBytes }
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw Error(error.message.replaceAll('DAWproject', 'Renoise'))
  }
}
