// LMMS projects: `.mmp` is XML, `.mmpz` is the same packed with zlib behind its length in four bytes.
import { unzip } from './reaper.js'

const MAX_PROJECT = 64 * 1024 * 1024 // lmms.MAX_BYTES
const TOO_LARGE = 'The LMMS project is larger than 64 MiB.'

export const isLmms = (file) => /\.mmpz?$/i.test(file.name)

async function unpack(file) {
  if (file.size > MAX_PROJECT) throw Error(TOO_LARGE)
  const packed = new Uint8Array(await file.slice(0, 6).arrayBuffer())
  // Some versions wrote plain XML under either name.
  const isPacked = packed.length === 6 && (packed[4] & 15) === 8 && (packed[4] * 256 + packed[5]) % 31 === 0
  if (!isPacked) return new Uint8Array(await file.arrayBuffer())
  const reader = file.slice(4).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read().catch(() => {
      throw Error('The LMMS project is damaged: it cannot be unpacked.')
    })
    if (done) break
    size += value.length
    if (size > MAX_PROJECT) {
      reader.cancel().catch(() => {})
      throw Error(TOO_LARGE)
    }
    parts.push(value)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}

/** The one project among the files, or in the one ZIP among them, unpacked, and the files beside it. */
export async function lmmsProject(files) {
  let selected = [...files]
  if (!selected.some(isLmms)) {
    const archives = selected.filter((file) => /\.zip$/i.test(file.name))
    if (archives.length === 1) selected = selected.filter((file) => file !== archives[0]).concat(await unzip(archives[0]))
  }
  const projects = selected.filter(isLmms)
  if (projects.length !== 1) throw Error('Choose one LMMS project (.mmp or .mmpz) or a ZIP containing one project.')
  const [project] = projects
  return { name: project.name.replace(/\.mmpz?$/i, ''), bytes: await unpack(project), files: selected.filter((file) => file !== project) }
}
