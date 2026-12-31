// Ardour sessions: a folder with an `.ardour` file and its recordings and MIDI files under `interchange`.
// The app reads the session itself (`ardour/`), and the recordings are matched as for REAPER.

const MAX_SESSION = 32 * 2 ** 20 // dawproject.parse_xml
const MAX_MIDI = 32 * 2 ** 20

export const isArdour = (name) => /\.ardour$/i.test(name)
const pathOf = (file) => file.webkitRelativePath || file.name

/**
 * Finds the session among `files` and reads it with its MIDI files. Every Error it throws has a message for the user.
 * @returns {Promise<{ name: string, bytes: Uint8Array, midi: { names: string[], sizes: Uint32Array, bytes: Uint8Array }, files: File[] }>}
 */
export async function readArdour(files) {
  let sessions = files.filter((file) => isArdour(file.name))
  // A folder also has its snapshots. The session has the name of the folder.
  if (sessions.length > 1) {
    const main = sessions.filter((file) => pathOf(file).split('/').at(-2) === file.name.slice(0, -7))
    if (main.length === 1) sessions = main
  }
  if (sessions.length !== 1) throw Error(sessions.length ? 'There are several Ardour sessions. Drop one of them with its interchange folder.' : 'There is no Ardour session (.ardour) in this folder.')
  const [session] = sessions
  if (session.size > MAX_SESSION) throw Error('The Ardour session is larger than 32 MiB.')
  const bytes = new Uint8Array(await session.arrayBuffer())
  return { name: session.name.slice(0, -7), bytes, midi: await midiOf(files), files: files.filter((file) => file !== session) }
}

/** The MIDI files among `files`: their names, sizes and bytes. */
async function midiOf(files) {
  const names = []
  const parts = []
  let total = 0
  for (const file of files) {
    // One that is left out is named in the preview. A name with a line break would shift the others.
    if (!/\.midi?$/i.test(file.name) || /[\r\n]/.test(file.name) || total + file.size > MAX_MIDI) continue
    const part = new Uint8Array(await file.arrayBuffer().catch(() => new ArrayBuffer(0)))
    total += part.length
    names.push(file.name)
    parts.push(part)
  }
  return packed(names, parts)
}

function packed(names, parts) {
  const sizes = Uint32Array.from(parts, (part) => part.length)
  const bytes = new Uint8Array(sizes.reduce((sum, size) => sum + size, 0))
  parts.reduce((at, part) => (bytes.set(part, at), at + part.length), 0)
  return { names, sizes, bytes }
}

/** The MIDI files of a session with those among `files`, which come first. The same object if there are none. */
export async function withMidi(midi, files) {
  const more = await midiOf(files)
  if (!more.names.length) return midi
  if (more.bytes.length + midi.bytes.length > MAX_MIDI) throw Error('The MIDI files are larger than 32 MiB.')
  return packed([...more.names, ...midi.names], [more, midi].flatMap(({ sizes, bytes }) => {
    let at = 0
    return [...sizes].map((size) => bytes.subarray(at, at += size))
  }))
}

/** One stereo recording from the two files that Ardour keeps for it. */
export function joined(left, right) {
  const length = Math.max(left.channels[0].length, right.channels[0].length)
  const channels = [left, right].map(({ channels: [data] }) => {
    if (data.length === length) return data
    const longer = new Float32Array(length)
    longer.set(data)
    return longer
  })
  return { ...left, channels }
}
