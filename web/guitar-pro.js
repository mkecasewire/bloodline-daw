// Guitar Pro files. The app reads the older ones as they are; a `.gp` file is a ZIP with the song as XML.
import { unzip } from './reaper.js'

export const GUITAR_PRO = '.gp3,.gp4,.gp5,.gp,.gpx'
// The limit of `guitarpro.read`.
const MAX_BYTES = 32_000_000

/** The bytes for `app_guitarpro_import`. Every Error it throws has a message for the user. */
export async function readGuitarPro(file) {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  let song = file
  if (start[0] === 0x50 && start[1] === 0x4b) {
    const files = await unzip(file).catch(() => { throw Error('the file is damaged') })
    song = files.find(({ name }) => /score\.gpif$/i.test(name))
    if (!song) throw Error('there is no song in it')
  }
  if (song.size > MAX_BYTES) throw Error('it is too large')
  return new Uint8Array(await song.arrayBuffer())
}
