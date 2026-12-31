// Several exported files in one ZIP.
import { writeArchive } from './bundle.js'
import { fileName, openOutput } from './stems.js'

const MAX_ZIP_BYTES = 0xfffffffe
const PIECE = 1 << 20

/** What an exported file is called: its part with its number in front, or the song. */
export function pieceName({ part, track }, song, extension) {
  return `${part === undefined ? song : `${String(track).padStart(2, '0')} ${fileName(part)}`}.${extension}`
}

async function* read(blob) {
  for (let at = 0; at < blob.size; at += PIECE) yield new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer())
}

/** Puts `files`, each { name, blob } with a name of its own, into a ZIP. One that is made on the way has { name, size, chunks() }. */
export async function zipFiles(files, onProgress = () => {}, signal) {
  // The ZIP writer takes one character for each byte of a name.
  const entries = files.map(({ name, blob, size = blob.size, chunks = () => read(blob) }) => ({
    name: String.fromCharCode(...new TextEncoder().encode(name)), size, chunks,
  }))
  const headers = new Set()
  let offset = 0
  for (const { name, size } of entries) {
    headers.add(offset)
    offset += 30 + name.length + size
  }
  const total = entries.reduce((sum, { name }) => sum + 46 + name.length, offset + 22)
  if (total > MAX_ZIP_BYTES) throw Error('These files are too large for one ZIP (over 4 GB). Choose a smaller format or a shorter range.')
  const output = await openOutput()
  try {
    await writeArchive(entries, total, async (data, position) => {
      signal?.throwIfAborted()
      // Flag bit 11 of a local header: the name is UTF-8. The writer copies the flags to its directory afterwards.
      if (headers.has(position)) data[7] |= 0x08
      await output.write(data, position)
      onProgress(Math.min(1, position / total))
    })
    const file = await output.finish()
    signal?.throwIfAborted()
    return file
  } catch (error) {
    await output.discard()
    if (error?.name === 'QuotaExceededError') throw Error('There is not enough storage space for these files. Free some disk space and try again.')
    throw error
  }
}
