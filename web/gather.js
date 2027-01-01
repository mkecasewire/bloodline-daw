// Dropped or chosen files and folders: a flat list, what each file is, and the sound in it.
import { wording } from './desktop.js'
import { listener, PIECE } from './long-import.js'
import { isScore } from './score.js'
import { readTags } from './tags.js'

const LIMIT = 2000
const HEAD_BYTES = 4096
// A browser decodes a file only as a whole, in memory.
const MAX_BYTES = 2 ** 30
// Anything this large is decoded alone, everything else in pairs.
const LARGE_BYTES = 100 * 2 ** 20

export const AUDIO_NAME = /\.(wav|wave|bwf|aiff?|aifc|flac|mp3|m4a|m4b|aac|ogg|oga|opus|caf|wma|weba)$/i
const NAMES = [
  ['audio', AUDIO_NAME],
  ['video', /\.(mp4|m4v|mov|webm|mkv|avi|mpe?g|ogv|wmv|flv|mts|m2ts)$/i],
  ['midi', /\.(midi?|rmi|kar)$/i],
  ['lyrics', /\.(lrc|srt|cho|crd|chopro|chordpro|chord|pro)$/i],
  ['score', /\.(musicxml|mxl|mscz|mscx|abc)$/i],
  ['preset', /\.ad[gv]$/i],
  ['vital', /\.vital$/i],
  ['guitarpro', /\.gp[345x]?$/i],
  // Files of the older `.mod` are known by a mark inside, since cameras use the same name.
  ['tracker', /\.(xm|it|s3m)$/i],
  ['live', /\.als$/i],
  ['clip', /\.alc$/i],
  ['renoise', /\.xrns$/i],
  // Pictures of X11 have the same ending; the app says so when it reads one.
  ['program', /\.xpm$/i],
  ['dawproject', /\.dawproject$/i],
  ['audacity', /\.aup[34]?$/i],
  ['aaf', /\.aaf$/i],
  ['ardour', /\.ardour$/i],
  ['lmms', /\.mmpz?$/i],
  ['sysex', /\.syx$/i],
  ['hydrogen', /\.h2(song|drumkit)$/i],
  ['project', /\.bloodline$/i],
]

/** Whether a file is called like a program of the MPC. */
export const isProgram = ({ name }) => /\.xpm$/i.test(name)

// Files that systems add by themselves. `Icon\r` is a Mac folder's own picture.
export const SYSTEM = /^(\..*|thumbs\.db|ehthumbs\.db|desktop\.ini|icon\r|__MACOSX|\$RECYCLE\.BIN|System Volume Information)$/i

// What stands behind the orders of a MOD file, by its number of channels.
const MOD_MARK = /^(M\.K\.|M!K!|N\.T\.|FLT[48]|OCTA|CD81|[1-9]CHN|[0-9][0-9]C[HN])$/

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Folder by folder, and "Kick 2" before "Kick 10". */
function byPath(a, b) {
  const left = a.path.split('/')
  const right = b.path.split('/')
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    // Names that differ only in capitals must still have a fixed order, or their folders would mix.
    const order = collator.compare(left[i], right[i]) || (left[i] < right[i] ? -1 : left[i] > right[i] ? 1 : 0)
    if (order) return order
  }
  return left.length - right.length
}

const refused = (path, reason) => ({ path, message: `${path} was not imported: ${reason}.` })

/** Every entry of a dropped folder. The browser gives them in parts and ends with an empty one. */
async function readEntries(folder) {
  const reader = folder.createReader()
  const all = []
  for (;;) {
    const part = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
    if (!part.length) return all
    all.push(...part)
  }
}

async function readHandles(folder) {
  const all = []
  for await (const handle of folder.values()) all.push(handle)
  return all
}

/** One shape for a `File`, a dropped entry and a handle from a picker: `list` for a folder, `open` for a file. */
function node(item, folder = '') {
  const path = folder + (item.webkitRelativePath || item.name)
  if (item.isDirectory) return { path, list: () => readEntries(item) }
  if (item.isFile) return { path, open: () => new Promise((resolve, reject) => item.file(resolve, reject)) }
  if (item.kind === 'directory') return { path, list: () => readHandles(item) }
  if (item.kind === 'file') return { path, open: () => item.getFile() }
  return { path, open: async () => item }
}

async function* walk(nodes, problems) {
  for (const { path, list, open } of nodes.sort(byPath)) {
    if (path.split('/').some((name) => SYSTEM.test(name))) continue
    if (open) {
      yield { path, open }
      continue
    }
    let items
    try {
      items = await list()
    } catch {
      problems.push(refused(path, 'the folder cannot be opened'))
      continue
    }
    yield* walk(items.map((item) => node(item, `${path}/`)), problems)
  }
}

/** Dropped data is gone after the event, so everything is taken from it at once. */
function roots(source) {
  if (!source.items) return [...source]
  return [...source.items]
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile())
    .filter(Boolean)
}

/**
 * Lists the files in `source`: a drop's `dataTransfer`, the `files` of an input, or an array of files, dropped entries
 * and handles. Call it inside the event. `path` starts with the name of the dropped folder.
 * @returns {Promise<{ files: { file: File, path: string, kind: string }[], problems: { path: string, message: string }[],
 *   notice: string, stopped: boolean }>}  `notice` tells the user that the limit was reached, or is empty. `seen` gets the path
 *   and the kind of each file at once
 */
export async function gather(source, { limit = LIMIT, signal, seen } = {}) {
  const files = []
  const problems = []
  let notice = ''
  for await (const { path, open } of walk(roots(source).map((item) => node(item)), problems)) {
    if (signal?.aborted) break
    if (files.length >= limit) {
      notice = `Only the first ${limit.toLocaleString('en')} files were taken. Import the rest in smaller folders.`
      break
    }
    try {
      const file = await open()
      const kind = await kindOf(file)
      files.push({ file, path, kind })
      seen?.(path, kind)
    } catch {
      problems.push(refused(path, 'the file cannot be opened'))
    }
  }
  return { files, problems, notice, stopped: !!signal?.aborted }
}

/** The audio files of `source`, as for `gather`, by their names only: `{ webkitRelativePath, getFile }` for each. No file is opened. */
export async function listAudio(source, limit) {
  const files = []
  for await (const { path, open } of walk(roots(source).map((item) => node(item)), [])) {
    if (files.length >= limit) break
    if (AUDIO_NAME.test(path)) files.push({ webkitRelativePath: path, getFile: open })
  }
  return files
}

/** A Live set is packed XML, and so is a Live clip. Presets are packed the same way but hold no set. */
async function holdsLiveSet(file) {
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  try {
    const { value } = await reader.read()
    return new TextDecoder().decode(value?.subarray(0, HEAD_BYTES)).includes('<LiveSet')
  } catch {
    return false
  } finally {
    reader.cancel().catch(() => {})
  }
}

/** 'audio', 'video', 'midi', 'score', 'tracker', 'guitarpro', 'live', 'clip', 'preset', 'vital', 'dawproject', 'audacity', 'aaf', 'ardour', 'sysex', 'project' or 'other'. The name counts only where the first bytes do not tell. */
export async function kindOf(file) {
  const b = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer())
  const text = new TextDecoder('latin1').decode(b)
  const word = (at) => text.slice(at, at + 4)
  const soundOr = (other) => (AUDIO_NAME.test(file.name) ? 'audio' : other)

  if (['RIFF', 'RF64', 'BW64'].includes(word(0))) {
    if (word(8) === 'WAVE') return 'audio'
    if (word(8) === 'AVI ') return 'video'
    if (word(8) === 'RMID') return 'midi'
  }
  if (word(0) === 'FORM' && ['AIFF', 'AIFC'].includes(word(8))) return 'audio'
  if (['fLaC', 'caff'].includes(word(0)) || text.startsWith('ID3')) return 'audio'
  if (word(0) === 'OggS') return text.includes('theora') ? 'video' : 'audio'
  if (word(0) === 'MThd') return 'midi'
  // Some files have two bytes for each letter.
  if (isScore(text.replaceAll('\0', ''))) return 'score'
  if (text.startsWith('FICHIER GUITAR', 1)) return 'guitarpro'
  if (text.startsWith('Extended Module: ') || word(0) === 'IMPM' || word(44) === 'SCRM' || MOD_MARK.test(word(1080))) return 'tracker'
  if (word(0) === 'PK\x03\x04' && text.startsWith('bloodline.json', 30)) return 'project'
  if (b[0] === 0x1f && b[1] === 0x8b && (await holdsLiveSet(file))) return /\.alc$/i.test(file.name) ? 'clip' : 'live'
  if (word(4) === 'ftyp') return ['M4A ', 'M4B '].includes(word(8)) ? 'audio' : soundOr('video')
  if (['moov', 'mdat', 'wide'].includes(word(4))) return soundOr('video')
  // Matroska and WebM name the format of each track.
  if (word(0) === '\x1aE\xdf\xa3') return /A_[A-Z]/.test(text) && !/V_[A-Z]/.test(text) ? 'audio' : soundOr('video')
  // Windows Media, MPEG program and transport streams, Flash.
  if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75) return soundOr('video')
  if (word(0) === '\0\0\x01\xba' || text.startsWith('FLV\x01')) return 'video'
  if (b[0] === 0x47 && b[188] === 0x47 && b[376] === 0x47) return 'video'
  // An MP3 or AAC frame. Layer I is left out: it looks like the start of a UTF-16 text.
  if (b[0] === 0xff) {
    const mp3 = (b[1] & 0xe0) === 0xe0 && [2, 4].includes(b[1] & 6) && b[2] >> 4 !== 15 && (b[2] & 12) !== 12
    if (mp3 || (b[1] & 0xf6) === 0xf0) return 'audio'
  }
  return NAMES.find(([, name]) => name.test(file.name))?.[0] ?? 'other'
}

/** Decodes one file and reads its tags. Every Error it throws has a message for the user. */
export async function readSound({ file, kind }, decode) {
  if (!file.size) throw Error('the file is empty')
  if (file.size > MAX_BYTES) throw Error('it is larger than 1 GB')
  let sample
  try {
    sample = await decode(file)
  } catch (error) {
    if (['NotReadableError', 'NotFoundError'].includes(error?.name)) throw Error('it can no longer be opened')
    if (error instanceof RangeError) throw Error('there is not enough memory for it')
    if (kind === 'video') throw Error('it has no sound, or Bloodline cannot read the sound of this kind of video')
    throw Error(wording('it is damaged, or the browser cannot read this kind of file', 'it is damaged, or Bloodline cannot read this kind of file'))
  }
  const frames = sample.channels ? sample.channels[0]?.length : sample.frames
  if (!frames) throw Error('there is no sound in it')
  try {
    const tags = await readTags(file, { seconds: frames / sample.rate })
    if (!sample.channels) return { sample, silent: sample.silent, tags, print: sample.print }
    const heard = listener(sample.rate)
    for (let at = 0; at < frames; at += PIECE) await heard.hear(sample.channels.map((data) => data.subarray(at, at + PIECE)))
    return { sample, silent: heard.silent(), tags, print: await heard.print() }
  } catch (error) {
    await sample.drop?.()
    throw error
  }
}

/**
 * Decodes the audio and video files of `gather`, at most two at a time, so that any number of them fits in memory.
 *
 * `decode(file, signal)` returns `{ rate, channels }`, like `decode` in `audio.js`, or a long one like `decodeToStore`, which is dropped after
 * its turn unless the song has it. `each({ index, file, path, kind, tags, sample,
 * silent, sameAs })` gets the results in the order of `files`, and the next files wait for it. `sameAs` is the index of an earlier
 * file with the same sound and playback tags. An Error from `each` counts as that file's, so its message must suit the user.
 * `progress({ index, path, state, finished, total })` has the state 'reading', 'done' or 'failed'.
 * Stopping lets the decoding under way finish, because browsers cannot interrupt it, but passes on nothing more.
 * @returns {Promise<{ done: number, problems: { path: string, message: string }[], stopped: boolean }>}
 */
export async function decodeAll(files, { decode, each, progress = () => {}, signal }) {
  const problems = []
  const seen = new Map()
  const total = files.length
  let next = 0
  let done = 0
  let turn = Promise.resolve()

  async function lane() {
    while (next < total && !signal?.aborted) {
      const index = next++
      const { path } = files[index]
      const report = (state) => progress({ index, path, state, finished: done + problems.length, total })
      const before = turn
      let leave
      turn = new Promise((resolve) => { leave = resolve })
      report('reading')
      let sound, failure
      try {
        sound = await readSound(files[index], (file) => decode(file, signal))
      } catch (error) {
        failure = error
      }
      await before
      if (!signal?.aborted) {
        try {
          if (failure) throw failure
          const { print, ...result } = sound
          // The app keeps tempo and key by sample ID. Distinct IDs can still share the stored audio.
          const { oneShot, loopBpm, key } = result.tags
          const playback = oneShot ? 'shot' : loopBpm ? [loopBpm, key?.tonic, key?.minor].join('/') : ''
          const id = print + ':' + playback
          await each({ index, ...files[index], ...result, sameAs: seen.get(id) })
          if (!seen.has(id)) seen.set(id, index)
          done++
        } catch (error) {
          failure = error
          problems.push(refused(path, error.message))
        }
        report(failure ? 'failed' : 'done')
      }
      await sound?.sample.drop?.()
      leave()
    }
  }

  const alone = files.some(({ file }) => file.size > LARGE_BYTES)
  await Promise.all(alone ? [lane()] : [lane(), lane()])
  return { done, problems, stopped: !!signal?.aborted }
}
