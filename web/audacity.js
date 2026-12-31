// Audacity projects: `.aup3`, a SQLite file that holds everything, and `.aup`, a text beside a folder of small sound files.
// A project can be larger than the memory, so only the pages and files that are needed are read, one after another.
// The app reads the document itself (`audacity/`). This follows the published descriptions of SQLite and of both formats.

const MAX_DOCUMENT = 64 * 2 ** 20
// Audacity's own limit is 64 million samples, but it makes pieces of a megabyte.
const MAX_ROW = 2 ** 28
const SPAN = 2 ** 20
const PAGES_KEPT = 16
const FLOAT = 0x0004000f

const isPacked = (name) => /\.aup[34]$/i.test(name)
export const isAudacity = (name) => /\.aup[34]?$/i.test(name)

const damaged = () => Error('The project is damaged or cut off')

function check(ok) {
  if (!ok) throw damaged()
}

async function bytesOf(blob, from, to) {
  check(from >= 0 && to >= from && to <= blob.size)
  const data = new Uint8Array(await blob.slice(from, to).arrayBuffer())
  check(data.length === to - from)
  return data
}

const u16 = (data, at) => (data[at] << 8) | data[at + 1]
const u32 = (data, at) => u16(data, at) * 65536 + u16(data, at + 2)

/** A number of one to nine bytes, and where the next begins. */
function varint(data, at) {
  let value = 0n
  for (let i = 0; i < 9; i++) {
    check(at < data.length)
    const byte = data[at++]
    if (i === 8) return [Number(BigInt.asIntN(64, (value << 8n) | BigInt(byte))), at]
    value = (value << 7n) | BigInt(byte & 127)
    if (byte < 128) return [Number(value), at]
  }
}

/** Reads tables of a SQLite file, a few pages at a time. */
export async function openDatabase(blob) {
  const head = await bytesOf(blob, 0, Math.min(100, blob.size))
  if (new TextDecoder('latin1').decode(head.subarray(0, 16)) !== 'SQLite format 3\0' || head.length < 100) throw Error('It is not an Audacity project')
  const size = u16(head, 16) === 1 ? 65536 : u16(head, 16)
  const usable = size - head[20]
  check(size >= 512 && !(size & (size - 1)) && usable >= 480)
  const pages = Math.floor(blob.size / size)
  const letters = new TextDecoder(['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][u32(head, 56)] ?? 'utf-8')
  const kept = new Map()

  async function page(n) {
    check(n >= 1 && n <= pages)
    let data = kept.get(n)
    kept.delete(n)
    data ??= await bytesOf(blob, (n - 1) * size, n * size)
    kept.set(n, data)
    if (kept.size > PAGES_KEPT) kept.delete(kept.keys().next().value)
    return data
  }

  /** The cells of a page of a table: `{ leaf, count, cell(i), last }`. */
  async function node(n) {
    const data = await page(n)
    const at = n === 1 ? 100 : 0
    const leaf = data[at] === 13
    check(leaf || data[at] === 5)
    const count = u16(data, at + 3)
    const list = at + (leaf ? 8 : 12)
    check(list + 2 * count <= usable)
    return {
      data, leaf, count, last: leaf ? 0 : u32(data, at + 8),
      cell(i) {
        const from = u16(data, list + 2 * i)
        check(from >= list && from < usable)
        if (!leaf) return { child: u32(data, from), id: varint(data, from + 4)[0] }
        const [length, next] = varint(data, from)
        const [id, start] = varint(data, next)
        return { id, length, start }
      },
    }
  }

  /** The bytes of a row, and what each of its columns is. The part that does not fit in the page lies in a chain of others. */
  async function record(data, { length, start }) {
    check(length > 0 && length <= MAX_ROW && length <= blob.size)
    const most = usable - 35
    let here = length
    if (length > most) {
      const least = Math.floor(((usable - 12) * 32) / 255) - 23
      const some = least + ((length - least) % (usable - 4))
      here = some <= most ? some : least
    }
    check(start + here + (here < length ? 4 : 0) <= usable)
    const row = new Uint8Array(length)
    row.set(data.subarray(start, start + here))
    let at = here
    let next = here < length ? u32(data, start + here) : 0
    while (at < length) {
      // The pages of a chain mostly lie side by side, so several are read at once.
      const first = next
      const want = Math.min(Math.ceil((length - at) / (usable - 4)), Math.max(1, SPAN / size), pages - first + 1)
      check(first >= 1 && want >= 1)
      const span = await bytesOf(blob, (first - 1) * size, (first - 1 + want) * size)
      for (let k = 0; k < want && at < length && next === first + k; k++) {
        const part = Math.min(length - at, usable - 4)
        row.set(span.subarray(k * size + 4, k * size + 4 + part), at)
        at += part
        next = u32(span, k * size)
      }
    }
    const columns = []
    let [end, place] = varint(row, 0)
    check(end <= length)
    for (let from = end; place < end;) {
      let kind
      ;[kind, place] = varint(row, place)
      check(kind >= 0)
      const bytes = kind >= 12 ? Math.floor((kind - 12) / 2) : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0, 0, 0][kind]
      check(from + bytes <= length)
      columns.push(kind >= 12 && kind % 2 === 0 ? row.subarray(from, from + bytes)
        : kind >= 13 ? letters.decode(row.subarray(from, from + bytes))
          : kind === 7 ? new DataView(row.buffer, from, 8).getFloat64(0)
            : kind === 8 || kind === 9 ? kind - 8
              : kind ? Number(BigInt.asIntN(8 * bytes, row.subarray(from, from + bytes).reduce((sum, b) => (sum << 8n) | BigInt(b), 0n))) : null)
      from += bytes
    }
    return columns
  }

  /** The row with a number, or undefined. */
  async function row(root, id) {
    for (let n = root, depth = 0; ; depth++) {
      check(depth < 20)
      const { data, leaf, count, last, cell } = await node(n)
      let [low, high] = [0, count]
      while (low < high) {
        const middle = (low + high) >> 1
        if (cell(middle).id < id) low = middle + 1
        else high = middle
      }
      if (leaf) return low < count && cell(low).id === id ? record(data, cell(low)) : undefined
      n = low < count ? cell(low).child : last
    }
  }

  // Page 1 lists the tables. Audacity has five or fewer.
  const tables = new Map()
  let seen = 0
  async function list(n, depth) {
    check(depth < 20 && ++seen < 200)
    const { data, leaf, count, last, cell } = await node(n)
    for (let i = 0; i < count; i++) {
      check(++seen < 200)
      if (!leaf) {
        await list(cell(i).child, depth + 1)
        continue
      }
      const [type, name, , root, sql] = await record(data, cell(i))
      if (type !== 'table' || typeof sql !== 'string') continue
      const names = sql.slice(sql.indexOf('(') + 1).split(',').map((part) => part.trim().split(/[\s"'`[\]]+/).find(Boolean)?.toLowerCase())
      tables.set(name, { root, names })
    }
    if (last) await list(last, depth + 1)
  }
  await list(1, 0)

  return {
    has: (table) => tables.has(table),
    /** A row by its number as an object, or undefined if there is none. */
    async row(table, id) {
      const { root, names } = tables.get(table)
      const values = await row(root, id)
      return values && Object.fromEntries(names.map((name, i) => [name, values[i]]))
    },
  }
}

/** Turns stored samples into numbers from -1 to 1. `wide` is how many bytes each has. */
function samplesOf(data, wide, float, little) {
  const count = Math.floor(data.length / wide)
  const out = new Float32Array(count)
  const view = new DataView(data.buffer, data.byteOffset, data.length)
  if (float) for (let i = 0; i < count; i++) out[i] = view.getFloat32(4 * i, little) || 0
  else if (wide === 2) for (let i = 0; i < count; i++) out[i] = view.getInt16(2 * i, little) / 32768
  else if (wide === 4) for (let i = 0; i < count; i++) out[i] = view.getInt32(4 * i, little) / 8388608
  else for (let i = 0; i < count; i++) out[i] = ((little ? view.getInt8(3 * i + 2) * 65536 + view.getUint16(3 * i, true) : view.getInt8(3 * i) * 65536 + view.getUint16(3 * i + 1))) / 8388608
  // A number that is not finite would silence the whole song.
  if (float) for (let i = 0; i < count; i++) if (!Number.isFinite(out[i])) out[i] = 0
  return out
}

/** A small sound file of an `.aup` project: 24 bytes, a summary, then the samples in the byte order of the computer that wrote it. */
async function readBlockFile(file, frames) {
  if (file.size < 24) return
  const head = new DataView(await file.slice(0, 24).arrayBuffer())
  const little = head.getUint32(0, true) === 0x2e736e64
  if (!little && head.getUint32(0) !== 0x2e736e64) return
  const offset = head.getUint32(4, little)
  const wide = { 3: 2, 4: 3, 6: 4 }[head.getUint32(12, little)]
  if (!wide || offset < 24 || offset > file.size) return
  const data = new Uint8Array(await file.slice(offset, offset + frames * wide).arrayBuffer())
  return samplesOf(data, wide, wide === 4, little)
}

const pathOf = (file) => file.webkitRelativePath || file.name

/**
 * Opens the one project among `files`. `data` is the document for the app, `packed` or as text. Every Error it throws has a
 * message for the user.
 * @returns {Promise<{ name: string, packed: boolean, data: Uint8Array, add: Function, count: Function, read: Function }>}
 */
export async function openAudacity(files) {
  const projects = files.filter((file) => isAudacity(file.name))
  if (projects.length !== 1) throw Error(projects.length ? 'Open one Audacity project at a time.' : 'Choose an Audacity project (.aup3 or .aup).')
  const [project] = projects
  const name = project.name.replace(/\.aup[34]?$/i, '')
  const refused = (error) => Error(`Cannot import ${project.name}. ${error instanceof RangeError ? 'There is not enough memory for it' : error.name === 'Error' ? error.message : 'It can no longer be opened'}.`)
  return isPacked(project.name) ? openPacked(project, name, files).catch((error) => { throw refused(error) })
    : openText(project, name, files).catch((error) => { throw refused(error) })
}

async function openPacked(project, name, files) {
  // The newest changes of a project that is still open lie in a second file, which only Audacity can put back.
  if (files.some((file) => file.size && /-wal$/i.test(file.name) && file.name.startsWith(project.name))) {
    throw Error('It is still open in Audacity, or was not closed properly. Open it there, save it and close it')
  }
  const database = await openDatabase(project)
  if (!database.has('project') || !database.has('sampleblocks')) throw Error('It is not an Audacity project')
  // What Audacity kept before it was closed the wrong way is newer than what was saved.
  const found = (database.has('autosave') && await database.row('autosave', 1)) || await database.row('project', 1)
  if (!found) throw Error('The project was never saved. Open it in Audacity and save it')
  const { dict, doc } = found
  check(dict instanceof Uint8Array && doc instanceof Uint8Array)
  if (dict.length + doc.length > MAX_DOCUMENT) throw Error('Its project file is too large')
  const data = new Uint8Array(dict.length + doc.length)
  data.set(dict)
  data.set(doc, dict.length)
  return {
    name, packed: true, data,
    add() {},
    count: () => ({ pieces: 0, missing: 0 }),
    read: (sound, options) => readSound(sound, options, async ({ id }) => {
      const row = await database.row('sampleblocks', id)
      if (!(row?.samples instanceof Uint8Array)) return
      const wide = { 0x00020001: 2, 0x00040001: 4, [FLOAT]: 4 }[row.sampleformat]
      return wide && samplesOf(row.samples, wide, row.sampleformat === FLOAT, true)
    }),
  }
}

async function openText(project, name, files) {
  if (project.size > MAX_DOCUMENT) throw Error('Its project file is too large')
  const data = new Uint8Array(await project.arrayBuffer())
  // By name, and all with that name, since a folder can hold several projects.
  const known = new Map()
  const add = (more) => {
    for (const file of more) {
      if (!/\.au$/i.test(file.name)) continue
      const key = file.name.toLowerCase()
      if (!known.has(key)) known.set(key, [])
      known.get(key).push(file)
    }
  }
  add(files)
  // The one in the folder of this project. If the folder was renamed, only a name that is there once is sure.
  const find = (file, folder) => {
    const all = known.get(file.toLowerCase()) ?? []
    return all.find((x) => folder && pathOf(x).split('/').includes(folder)) ?? (all.length === 1 ? all[0] : undefined)
  }
  let folder = ''
  return {
    name, packed: false, data, add,
    count(needs) {
      folder = needs.folder
      const names = new Set(needs.sounds.flatMap(({ channels }) => channels.flat()).map(({ file }) => file).filter(Boolean))
      return { pieces: names.size, missing: [...names].filter((file) => !find(file, folder)).length }
    },
    read: (sound, options) => readSound(sound, options, async ({ file, frames }) => {
      const found = find(file, folder)
      return found && readBlockFile(found, frames)
    }),
  }
}

/** Puts a recording together. `lost` counts the pieces that are not there, which stay silent. */
async function readSound({ rate, frames, channels }, { cancelled = () => false, progress = () => {} } = {}, fetchPiece) {
  const total = channels.reduce((sum, pieces) => sum + pieces.length, 0)
  const sample = { rate, channels: channels.map(() => new Float32Array(frames)) }
  let [lost, done] = [0, 0]
  for (const [c, pieces] of channels.entries()) {
    let at = 0
    for (const piece of pieces) {
      if (cancelled()) return
      progress(done++ / total)
      if ((piece.file || piece.id) && piece.frames) {
        let data
        try {
          data = await fetchPiece(piece)
        } catch (error) {
          // One damaged piece does not cost the rest.
          if (error instanceof RangeError) throw error
        }
        if (!data || data.length < piece.frames) lost++
        if (data) sample.channels[c].set(data.subarray(0, piece.frames), at)
      }
      at += piece.frames
    }
  }
  return { sample, lost }
}
