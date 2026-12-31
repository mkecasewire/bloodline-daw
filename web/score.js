// Sheet music in a file: MusicXML or a score of MuseScore as it is, or packed with other files (.mxl, .mscz).
import { arrive } from './late.js'

// As much as the app reads.
const MAX_BYTES = 32 * 1024 * 1024
const MAX_CONTAINER = 64 * 1024

/** Whether the start of a file, as text, is that of sheet music. */
export const isScore = (text) => /<(score-(partwise|timewise)|museScore)\b/.test(text)

/** The bytes of the sheet music in `file`, in UTF-8. Every Error it throws is the end of a sentence for the user. */
export async function readScore(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  if (head[0] === 0x50 && head[1] === 0x4b) return toUtf8(await unpack(file))
  if (file.size > MAX_BYTES) throw Error('it is larger than 32 MB')
  return toUtf8(new Uint8Array(await file.arrayBuffer()))
}

/** The container names the score. The rest of the archive, such as pictures, is not unpacked. */
async function unpack(file) {
  const { indexDawproject, readDawprojectEntry } = await arrive(() => import('./dawproject-import.js'))
  let entry
  try {
    const { entries } = await indexDawproject(file)
    const container = entries.get('META-INF/container.xml')
    if (container) {
      const xml = new TextDecoder().decode(await readDawprojectEntry(file, container, MAX_CONTAINER))
      const [, , path = ''] = xml.match(/<rootfile\s[^>]*?full-path\s*=\s*(["'])(.*?)\1/) ?? []
      entry = entries.get(path.replaceAll('&apos;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
    }
    entry ??= [...entries.values()].find(({ path }) => /^(?!META-INF\/).*\.(music)?xml$|^[^/]*\.mscx$/i.test(path))
  } catch {
    throw Error('the packed file is damaged')
  }
  if (!entry) throw Error('there is no sheet music in it')
  if (entry.size > MAX_BYTES) throw Error('it is larger than 32 MB')
  try {
    return await readDawprojectEntry(file, entry, MAX_BYTES)
  } catch {
    throw Error('the packed file is damaged')
  }
}

/** Older programs write UTF-16, or Latin-1 and say so in the first line. */
function toUtf8(bytes) {
  const wide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0) ? 'utf-16le'
    : (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c) ? 'utf-16be' : ''
  const named = new TextDecoder('latin1').decode(bytes.subarray(0, 200)).match(/^[^>]*encoding\s*=\s*["']([\w.:-]+)/)?.[1] ?? 'utf-8'
  const encoding = wide || (/^utf-?(8|16)/i.test(named) ? 'utf-8' : named)
  if (encoding === 'utf-8') return bytes
  try {
    return new TextEncoder().encode(new TextDecoder(encoding).decode(bytes))
  } catch {
    throw Error('its letters are written in a way that the browser does not know')
  }
}
