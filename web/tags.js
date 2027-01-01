// Metadata only. All sample counts are per channel at the file rate (48 kHz for Opus).
// Limits cover corrupt counts and files containing huge amounts of irrelevant metadata.
const TEXT = 200
const utf8 = new TextDecoder()
const encoder = new TextEncoder()
const latin = (b) => String.fromCharCode(...b)
const ascii = (b, start, length) => latin(b.subarray(start, start + length))
const u32 = (b, i = 0) => new DataView(b.buffer, b.byteOffset, b.length).getUint32(i)
const le32 = (b, i = 0) => new DataView(b.buffer, b.byteOffset, b.length).getUint32(i, true)
const u64 = (b, i) => u32(b, i) * 2 ** 32 + u32(b, i + 4)
const u24 = (b, i) => b[i] * 65536 + b[i + 1] * 256 + b[i + 2]

function clean(s) {
  const bytes = new Uint8Array(TEXT)
  const { written } = encoder.encodeInto(s.split('\0', 1)[0].trim(), bytes)
  return utf8.decode(bytes.subarray(0, written))
}

function tempo(s) {
  if (!/^\d{2,3}(?:\.\d+)?$/.test(s)) return
  const bpm = Number(s)
  if (bpm >= 20 && bpm <= 400) return bpm
}

function key(s, tag = '') {
  // Camelot wheel, 8A = A minor and 8B = C major.
  const wheel = tag && /^(1[0-2]|[1-9])([AB])$/i.exec(s)
  if (wheel) {
    const minor = wheel[2].toUpperCase() === 'A'
    return { tonic: (7 * (Number(wheel[1]) + 4) + (minor ? 9 : 0)) % 12, minor }
  }
  const m = /^([a-g])([#♯b♭]?)[ -]?(major|minor|maj|min|m)?$/i.exec(s)
  // Only ID3 defines a bare tonic as major. A filename or free-form comment needs a mode.
  if (!m || (tag !== 'TKEY' && !m[3])) return
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()]
  const alter = !m[2] ? 0 : /[#♯]/.test(m[2]) ? 1 : -1
  return { tonic: (base + alter + 12) % 12, minor: m[3] === 'm' || /^min/i.test(m[3]) }
}

/** Conservative filename hints. Ignore conflicting hints and unlabelled numbers. */
export function factsFromName(name) {
  const facts = {}
  const bpms = new Set(),
    keys = new Map()
  const stem = String(name)
    .split(/[\\/]/)
    .pop()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
  for (const match of stem.matchAll(
    /(?:^|[^a-z0-9.])(?:(\d{2,3}(?:\.\d+)?)[ _-]*bpm|bpm[ _-]*(\d{2,3}(?:\.\d+)?))(?=$|[^a-z0-9.])/gi,
  )) {
    const bpm = tempo(match[1] || match[2])
    if (bpm) bpms.add(bpm)
  }
  for (const match of stem.matchAll(/(?:^|[^a-z0-9])([a-g][#♯b♭]?[ _-]?(?:minor|major|min|maj|m))(?=$|[^a-z0-9])/gi)) {
    const k = key(match[1].replace('_', ' '))
    if (k) keys.set(k.tonic + '/' + k.minor, k)
  }
  if (bpms.size === 1) facts.bpm = [...bpms][0]
  if (keys.size === 1) facts.key = [...keys.values()][0]
  return facts
}

function put(out, field, raw) {
  const value = clean(raw)
  if (!value) return
  switch (field.toUpperCase()) {
    case 'TITLE':
      out.title = value
      break
    case 'ARTIST':
      out.artist = value
      break
    case 'ALBUM':
      if (out.all) out.album = value
      break
    case 'YEAR':
    case 'DATE':
      if (out.all && /^\d{4}/.test(value)) out.year = value.slice(0, 4)
      break
    case 'TRACK':
    case 'TRACKNUMBER': {
      const [, track, tracks] = /^(\d{1,4})(?:\/(\d{1,4}))?$/.exec(value) ?? []
      if (out.all && track) Object.assign(out, { track: Number(track), ...(tracks && { tracks: Number(tracks) }) })
      break
    }
    case 'TRACKTOTAL':
    case 'TOTALTRACKS':
      if (out.all && /^\d{1,4}$/.test(value)) out.tracks = Number(value)
      break
    case 'BPM':
    case 'TEMPO': {
      const bpm = tempo(value)
      if (bpm) out.bpm = bpm
      break
    }
    case 'TKEY':
    case 'KEY':
    case 'INITIALKEY':
    case 'INITIAL KEY': {
      const parsed = key(value, field)
      if (parsed) out.key = parsed
    }
  }
}

function check(ok) {
  if (!ok) throw Error('Invalid metadata')
}

function reader(blob, all) {
  // With everything, a picture must fit too.
  let budget = all ? 2 ** 25 : 2 ** 20
  let calls = 8192
  return async (at, length, end = blob.size) => {
    check(
      --calls >= 0 &&
        Number.isSafeInteger(at) &&
        Number.isSafeInteger(length) &&
        at >= 0 &&
        length >= 0 &&
        at + length <= end &&
        end <= blob.size &&
        length <= budget,
    )
    budget -= length
    const bytes = new Uint8Array(await blob.slice(at, at + length).arrayBuffer())
    check(bytes.length === length)
    return bytes
  }
}

// ID3.org ID3v1 and ID3v2.2, 2.3 and 2.4 structure and native frames specifications.
function syncSize(b, i) {
  let size = 0
  for (const byte of b.subarray(i, i + 4)) {
    check(byte < 128)
    size = size * 128 + byte
  }
  return size
}

function id3Text(data) {
  const text = data.subarray(1)
  switch (data[0]) {
    case 0:
      return latin(text)
    case 1:
      return new TextDecoder(text[0] === 254 && text[1] === 255 ? 'utf-16be' : 'utf-16le').decode(text)
    case 2:
      return new TextDecoder('utf-16be').decode(text)
    case 3:
      return utf8.decode(text)
    default:
      return ''
  }
}

const frameNames = new Map([
  ['TT2', 'title'],
  ['TIT2', 'title'],
  ['TP1', 'artist'],
  ['TPE1', 'artist'],
  ['TAL', 'album'],
  ['TALB', 'album'],
  ['TYE', 'year'],
  ['TYER', 'year'],
  ['TDRC', 'year'],
  ['TRK', 'track'],
  ['TRCK', 'track'],
  ['TBP', 'bpm'],
  ['TBPM', 'bpm'],
  ['TKE', 'TKEY'],
  ['TKEY', 'TKEY'],
])

/** Counts a picture, whether it can be read or not. */
const seen = (out) => { out.pictures = (out.pictures ?? 0) + 1 }

// A picture of an ID3 frame: the encoding, the type of the file, what it shows and a description come before it.
function id3Picture(b) {
  const kind = b.indexOf(0, 1)
  if (kind < 0) return
  let at = kind + 2
  const wide = b[0] === 1 || b[0] === 2
  while (at < b.length && (b[at] || (wide && b[at + 1]))) at += wide ? 2 : 1
  at += wide ? 2 : 1
  if (at < b.length) return new Blob([b.subarray(at)], { type: latin(b.subarray(1, kind)) })
}

async function id3(read, header, end, out) {
  const version = header[3],
    flags = header[5]
  if (version < 2 || version > 4 || (version === 2 && flags & 64)) return
  const legacy = version < 4 && flags & 128
  let at = 10
  // Before v2.4 frame lengths count decoded bytes. Walk escaped data only as far
  // as needed. Never buffer a picture just to reach a later text frame.
  async function take(size, keep = size) {
    check(at + size <= end)
    if (!legacy) {
      const bytes = keep ? await read(at, Math.min(keep, size), end) : null
      at += size
      return bytes
    }
    const bytes = new Uint8Array(Math.min(size, keep))
    let count = 0
    while (count < size) {
      const chunk = await read(at, Math.min(size - count, 4096), end)
      for (let j = 0; j < chunk.length; j++) {
        if (count < keep) bytes[count] = chunk[j]
        count++
        at++
        if (chunk[j] === 255 && at < end) {
          const next = j + 1 < chunk.length ? chunk[j + 1] : (await read(at, 1, end))[0]
          if (next === 0) {
            j++
            at++
          }
        }
      }
    }
    return bytes
  }
  if (flags & 64) {
    const b = await take(4)
    const size = version === 4 ? syncSize(b, 0) - 4 : u32(b)
    check(size >= 0)
    await take(size, 0)
  }
  const n = version === 2 ? 6 : 10
  for (let i = 0; i < 1024 && at + n <= end; i++) {
    const h = await take(n)
    const name = ascii(h, 0, version === 2 ? 3 : 4)
    if (!/^[A-Z0-9]+$/.test(name)) break
    const size = version === 2 ? u24(h, 3) : version === 3 ? u32(h, 4) : syncSize(h, 4)
    const field = frameNames.get(name)
    if (out.all && name === 'CHAP') out.chapters = true
    if (out.all && (name === 'APIC' || name === 'PIC')) seen(out)
    const picture = out.all && !out.picture && name === 'APIC'
    const skip = version === 3 ? h[9] & 192 : version === 4 && h[9] & 12
    let data = await take(size, skip ? 0 : picture ? size : field ? 1024 : 0)
    if (!(field || picture) || skip || !size) continue
    if (version === 4 && (flags & 128 || h[9] & 2)) {
      data = data.filter((b, j) => b || data[j - 1] !== 255)
    }
    if (version === 4 && h[9] & 1) data = data.subarray(4)
    if (version === 4 ? h[9] & 64 : h[9] & 32) data = data.subarray(1)
    if (picture) out.picture = id3Picture(data)
    else put(out, field, id3Text(data))
  }
}

// Xing VBR header and LAME Info Tag revision 0. Frame count excludes the Info frame.
async function mp3(read, at, end, out) {
  if (at + 4 > end) return
  const h = await read(at, 4)
  const version = (h[1] >> 3) & 3
  if (h[0] !== 255 || (h[1] & 0xe6) !== 0xe2 || version === 1 || (h[2] & 12) === 12) return
  const mono = h[3] >> 6 === 3
  if (out.all) Object.assign(out, { rate: [44100, 48000, 32000][(h[2] >> 2) & 3] >> [2, 0, 1, 0][version], sides: mono ? 1 : 2 })
  at += 4 + (version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17)
  const tag = await read(at, 8)
  if (!['Info', 'Xing'].includes(ascii(tag, 0, 4))) return
  const flags = u32(tag, 4)
  at += 8
  const count = flags & 1 ? u32(await read(at, 4)) : 0
  at += (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0)
  const lame = await read(at, 24)
  if (!['LAME', 'Lavc', 'Lavf'].includes(ascii(lame, 0, 4))) return
  const delay = u24(lame, 21)
  const lead = delay >> 12,
    padding = delay & 4095
  const frames = count * (version === 3 ? 1152 : 576) - lead - padding
  if (count && frames < 0) return
  Object.assign(out, { lead, padding })
  if (count) out.frames = frames
}

// QuickTime File Format (movie, media, edit list and metadata atoms), iTunes
// ilst and iTunSMPB. Walk only known container paths, never mdat or cover art.
export async function* boxes(read, at, end) {
  while (at + 8 <= end) {
    const header = await read(at, 8, end)
    let length = u32(header) || end - at
    let head = 8
    if (length === 1) {
      length = u64(await read(at + 8, 8, end), 0)
      head = 16
    }
    check(length >= head && length <= end - at)
    yield { kind: ascii(header, 4, 4), start: at + head, end: at + length }
    at += length
  }
}

function gap(out, text) {
  const hex = text.trim().split(/\s+/)
  if (hex.length < 4 || !hex.slice(0, 4).every((s) => /^[\da-f]{1,16}$/i.test(s))) return
  const [, lead, padding, frames] = hex.map((s) => Number.parseInt(s, 16))
  if (Number.isSafeInteger(lead + padding + frames) && frames) Object.assign(out, { lead, padding, frames })
}

async function items(read, at, end, out) {
  for await (const item of boxes(read, at, end)) {
    if (!['©nam', '©ART', 'tmpo', '----', ...(out.all ? ['©alb', '©day', 'trkn', 'covr'] : [])].includes(item.kind)) continue
    let name, text
    for await (const { kind, start, end } of boxes(read, item.start, item.end)) {
      if (kind === 'name' && end >= start + 4) {
        name = utf8.decode(await read(start + 4, Math.min(end - start - 4, 64), end))
      }
      if (kind !== 'data' || end < start + 8) continue
      const data = await read(start, item.kind === 'covr' ? end - start : Math.min(520, end - start), end)
      const raw = data.subarray(8)
      if (item.kind === 'tmpo') {
        if (raw.length === 2) put(out, 'BPM', String(raw[0] * 256 + raw[1]))
      } else if (item.kind === 'covr') {
        seen(out)
        out.picture ??= new Blob([raw], { type: u32(data) === 14 ? 'image/png' : 'image/jpeg' })
      } else if (item.kind === 'trkn') {
        if (raw.length >= 6 && raw[2] * 256 + raw[3]) out.track = raw[2] * 256 + raw[3]
        if (raw.length >= 6 && raw[4] * 256 + raw[5]) out.tracks = raw[4] * 256 + raw[5]
      } else {
        text = (u32(data) === 2 ? new TextDecoder('utf-16be') : utf8).decode(raw)
        if (item.kind === '©nam') put(out, 'title', text)
        if (item.kind === '©ART') put(out, 'artist', text)
        if (item.kind === '©alb') put(out, 'album', text)
        if (item.kind === '©day') put(out, 'year', text)
      }
    }
    if (name === 'iTunSMPB' && text) gap(out, text)
    if (name === 'initialkey' && text) put(out, 'TKEY', text)
  }
}

async function movie(read, size, out) {
  let movieScale
  const tracks = []
  async function walk(at, end, track, depth) {
    check(depth < 9)
    for await (const box of boxes(read, at, end)) {
      const { kind, start, end: stop } = box
      const head = (length) => read(start, Math.min(stop - start, length), stop)
      if (kind === 'trak' && !track) {
        const next = {}
        tracks.push(next)
        await walk(start, stop, next, depth + 1)
      } else if (['moov', 'mdia', 'minf', 'stbl', 'edts', 'udta', 'meta'].includes(kind)) {
        await walk(start + (kind === 'meta' ? 4 : 0), stop, track, depth + 1)
      } else if (out.all && kind === 'tref' && track) {
        for await (const link of boxes(read, start, stop)) if (link.kind === 'chap') out.chapters = true
      } else if (out.all && kind === 'chpl') {
        out.chapters = true
      } else if (kind === 'ilst') {
        await items(read, start, stop, out)
      } else if (kind === 'mvhd' || (track && kind === 'mdhd')) {
        const b = await head(32)
        const k = b[0] === 1 ? 20 : 12
        if (kind === 'mvhd') movieScale = u32(b, k)
        else {
          track.scale = u32(b, k)
          track.duration = b[0] === 1 ? u64(b, k + 4) : u32(b, k + 4)
        }
      } else if (track && kind === 'hdlr') {
        track.type = ascii(await head(12), 8, 4)
      } else if (track && kind === 'stsd') {
        const b = await head(44)
        if (ascii(b, 12, 4) === 'mp4a') track.rate = u32(b, 40) >>> 16
      } else if (track && kind === 'elst') {
        const b = await head(28)
        // Only a single forward, unit-rate edit represents simple gapless trimming.
        if (u32(b, 4) !== 1 || b[0] > 1) continue
        const wide = b[0] === 1
        const offset = wide ? 16 : 12
        if (b[offset] >= 128 || u32(b, wide ? 24 : 16) !== 65536) continue
        track.start = wide ? u64(b, offset) : u32(b, offset)
        track.length = wide ? u64(b, 8) : u32(b, 8)
      }
    }
  }
  await walk(0, size, null, 0)
  const t = tracks.find((t) => t.type === 'soun') ?? (tracks.length === 1 && !tracks[0].type ? tracks[0] : null)
  // Some encoders say half the rate that the sound then has.
  if (out.all && t?.rate >= 32000) out.rate = t.rate
  if (out.frames || !movieScale) return
  if (!t?.scale || !t.length || t.start > t.duration) return
  const rate = t.rate || t.scale
  const lead = Math.round((t.start * rate) / t.scale)
  const available = Math.round((t.duration * rate) / t.scale) - lead
  const frames = Math.min(available, Math.round((t.length * rate) / movieScale))
  if (frames > 0 && Number.isSafeInteger(available + lead)) {
    Object.assign(out, { lead, frames, padding: available - frames })
  }
}

// Xiph Vorbis I §5. The vendor and comment lengths are little-endian, also in FLAC.
async function comments(read, at, end, out) {
  const length = async () => le32(await read(at, 4, end))
  at += 4 + (await length())
  const count = await length()
  at += 4
  for (let i = 0; i < Math.min(count, 1024); i++) {
    const n = await length()
    at += 4
    check(n <= end - at)
    const bytes = await read(at, Math.min(n, 32), end)
    const eq = bytes.indexOf(61)
    if (eq > 0) {
      const name = ascii(bytes, 0, eq)
      if (out.all && /^cuesheet$/i.test(name)) out.cueSheet = true
      if (out.all && /^chapter\d+$/i.test(name)) out.chapters = true
      if (out.all && /^(metadata_block_picture|coverart)$/i.test(name)) seen(out)
      if (/^(title|artist|bpm|tempo|key|initial ?key|album|date|year|tracknumber|tracktotal|totaltracks)$/i.test(name)) {
        const part = n <= 32 ? bytes.subarray(eq + 1) : await read(at + eq + 1, Math.min(n - eq - 1, 256), end)
        put(out, name, utf8.decode(part))
      }
    }
    at += n
  }
}

// RFC 9639, STREAMINFO and VORBIS_COMMENT metadata blocks.
async function flac(read, size, out) {
  let at = 4
  while (at + 4 <= size) {
    const header = await read(at, 4)
    const type = header[0] & 127
    const n = u24(header, 1)
    at += 4
    check(at + n <= size)
    if (!type && n === 34) {
      const b = await read(at + 10, 8)
      const frames = (b[3] & 15) * 2 ** 32 + u32(b, 4)
      if (frames) out.frames = frames
      if (out.all) Object.assign(out, { rate: u24(b, 0) >> 4, sides: ((b[2] >> 1) & 7) + 1, bits: ((b[2] & 1) << 4) + (b[3] >> 4) + 1 })
    }
    if (type === 4) await comments(read, at, at + n, out)
    if (type === 5 && out.all) out.cueSheet = true
    if (type === 6 && out.all) seen(out)
    if (type === 6 && out.all && !out.picture) {
      const b = await read(at, n)
      const kind = 8 + u32(b, 4)
      const data = kind + 24 + u32(b, kind)
      if (data < n) out.picture = new Blob([b.subarray(data)], { type: ascii(b, 8, kind - 8) })
    }
    if (header[0] & 128) break
    at += n
  }
}

// What a sampler wants to know: the first forward loop as { start, end } in frames without the end itself, the others as `loops` with
// their `kind` and how many `times` they play, and the root as `note`.
function sampler(b, out) {
  if (b.length < 36) return
  if (le32(b, 12) < 128) out.note = le32(b, 12)
  for (let at = 36, left = le32(b, 28); left && at + 24 <= b.length; at += 24, left--) {
    const [mode, start, last] = [le32(b, at + 4), le32(b, at + 8), le32(b, at + 12)]
    if (start > last) continue
    if (mode === 0 && !out.loop) out.loop = { start, end: last + 1 }
    else (out.loops ??= []).push({ start, end: last + 1, kind: mode, times: le32(b, at + 20) })
  }
}

// The names of the cue markers of a WAV file by their numbers, and which of them have a length.
function labels(b, names, regions) {
  for (let at = 4; at + 12 <= b.length; ) {
    const size = le32(b, at + 4)
    const id = le32(b, at + 8)
    const kind = ascii(b, at, 4)
    if (kind === 'labl') names.set(id, words(b.subarray(at + 12, at + 8 + size)))
    if (kind === 'ltxt' && at + 16 <= b.length && le32(b, at + 12)) regions.add(id)
    at += 8 + size + (size % 2)
  }
}

// A name in UTF-8, or in the letters of old Windows programs.
function words(b) {
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    text = new TextDecoder('windows-1252').decode(b)
  }
  return text.split('\0', 1)[0]
}

function cues(b) {
  const found = []
  for (let at = 4, left = b.length < 4 ? 0 : le32(b); left && at + 24 <= b.length; at += 24, left--) found.push([le32(b, at), le32(b, at + 20)])
  return found
}

// The same of an AIFF file, whose loops go from one of its marks to another. It has one while a note is held and one after that.
function instrument(b, marks, out) {
  if (b.length < 20) return
  if (b[0] < 128) out.note = b[0]
  const word = (at) => b[at] * 256 + b[at + 1]
  const ends = new Set()
  for (const at of [8, 14]) {
    const [mode, first, last] = [word(at), word(at + 2), word(at + 4)]
    const [start, end] = [marks.get(first)?.frame, marks.get(last)?.frame]
    if (!(mode === 1 || mode === 2) || !(start < end)) continue
    if (at === 8 && mode === 1) out.loop = { start, end }
    else (out.loops ??= []).push({ start, end, kind: mode - 1, times: 0 })
    ends.add(first).add(last)
  }
  // The ends of the loops are no markers.
  for (const id of ends) marks.delete(id)
}

function readMarks(b) {
  const marks = new Map()
  for (let at = 2, left = b[0] * 256 + b[1]; left && at + 7 <= b.length; left--) {
    marks.set(b[at] * 256 + b[at + 1], { name: words(b.subarray(at + 7, at + 7 + b[at + 6])), frame: u32(b, at + 2) })
    at += 7 + b[at + 6] + ((b[at + 6] + 1) % 2)
  }
  return marks
}

const INFO = { INAM: 'title', IART: 'artist', IPRD: 'album', ICRD: 'year', ITRK: 'track', NAME: 'title', AUTH: 'artist' }

// The oldest details of a WAV or AIFF file. An ID3 tag knows more.
function info(name, data, out) {
  const field = INFO[name]
  if (field && !out[field]) put(out, field, utf8.decode(data))
}

// ACID and Apple Loops describe a file, unlike smpl and INST which mark a region of it.
// AIFF Anatomy (hed0rah) documents basc and the beat-count calculation. CAF uses
// big-endian sizes without padding (Apple CAF specification). The Apple Loops UUID
// contains a CAF string table documented by jhorology/apple-loops-meta-reader.
function acid(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.length)
  const flags = le32(b)
  const beats = le32(b, 12)
  const bpm = view.getFloat32(20, true)
  if (flags & 1) return { oneShot: true }
  if (bpm !== 0 && !(bpm >= 20 && bpm <= 400)) return
  if (!bpm && !beats) return
  const note = view.getUint16(4, true)
  return { bpm, beats, tonic: flags & 2 && note < 128 ? note % 12 : undefined }
}

function basic(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.length)
  const beats = u32(b, 4)
  const root = view.getUint16(8)
  const scale = view.getUint16(10)
  const type = view.getUint16(16)
  if (type === 1) return { oneShot: true }
  if (!beats || type !== 0) return
  const label = ascii(b, 8, 2).replaceAll('\0', '').trim()
  const named = root > 127 ? key(label, 'TKEY') : undefined
  const tonic = named?.tonic ?? (root > 0 && root < 128 ? root % 12 : undefined)
  return { beats, tonic, minor: scale === 1 || scale === 2 ? scale === 1 : undefined }
}

function appleStrings(b) {
  const count = u32(b)
  if (count > 256 || b.at(-1) !== 0) return
  const words = utf8.decode(b.subarray(4)).split('\0')
  if (words.length < count * 2 + 1) return
  const fields = new Map()
  for (let i = 0; i < count; i++) fields.set(words[2 * i].replaceAll(' ', '').toLowerCase(), words[2 * i + 1])
  const beats = Number(fields.get('beatcount'))
  const mode = fields.get('keytype')?.toLowerCase()
  const tonic = key(fields.get('keysignature') ?? '', 'TKEY')?.tonic
  if (fields.get('looptype')?.toLowerCase().replace(/[- ]/g, '') === 'oneshot') return { oneShot: true }
  if (Number.isSafeInteger(beats) && beats > 0) return { beats, tonic, minor: ['major', 'minor'].includes(mode) ? mode === 'minor' : undefined }
}

async function caf(read, blob, out) {
  for (let at = 8; at + 12 <= blob.size;) {
    const h = await read(at, 12)
    const size = u64(h, 4)
    const name = ascii(h, 0, 4)
    at += 12
    if (!Number.isSafeInteger(size) || size > blob.size - at) return
    if (name === 'basc' && size >= 18) out.loopInfo = basic(await read(at, 18))
    if (name === 'uuid' && size >= 20 && size <= 65536) {
      const uuid = await read(at, 16)
      if ([0x29819273, 0xb5bf4aef, 0xb78d62d1, 0xef90bb2c].every((x, i) => u32(uuid, 4 * i) === x)) {
        out.loopInfo = appleStrings(await read(at + 16, size - 16))
      }
    }
    at += size
  }
}

// The ID3 tag that a WAV or AIFF file can hold in a chunk of its own. With everything, also what other chunks say.
async function riff(read, blob, out, sizeOf) {
  let marks = new Map(), points = [], root
  const names = new Map(), regions = new Set()
  for (let at = 12; at + 8 <= blob.size; ) {
    const header = await read(at, 8)
    const start = at + 8
    const size = sizeOf(header, 4)
    const name = ascii(header, 0, 4)
    if (/^id3 $/i.test(name)) {
      const tag = blob.slice(start, start + size)
      const inner = reader(tag, out.all)
      const h = await inner(0, 10)
      if (ascii(h, 0, 3) === 'ID3') await id3(inner, h, Math.min(10 + syncSize(h, 6), tag.size), out)
    } else if (name === 'acid' && sizeOf === le32 && size === 24) {
      const b = await read(start, size)
      if (out.all) out.acid = b
      out.loopInfo = acid(b)
    } else if (name === 'basc' && sizeOf === u32 && size >= 18 && size <= blob.size - start) {
      out.loopInfo = basic(await read(start, 18))
    } else if (out.all && /^(fmt |smpl|cue |LIST|MARK|INST|NAME|AUTH)$/.test(name)) {
      const b = await read(start, size)
      if (name === 'fmt ' && size >= 16) Object.assign(out, { sides: b[2], rate: le32(b, 4), bits: b[14] })
      if (name === 'smpl') sampler(b, out)
      if (name === 'cue ') points = cues(b)
      if (name === 'LIST' && ascii(b, 0, 4) === 'adtl') labels(b, names, regions)
      if (name === 'LIST' && ascii(b, 0, 4) === 'INFO') {
        for (let i = 4; i + 8 <= size; i += 8 + le32(b, i + 4) + (le32(b, i + 4) % 2)) info(ascii(b, i, 4), b.subarray(i + 8, i + 8 + le32(b, i + 4)), out)
      }
      info(name, b, out)
      if (name === 'MARK') marks = readMarks(b)
      if (name === 'INST') root = b
    }
    at = start + size + (size % 2)
  }
  if (root) instrument(root, marks, out)
  const markers = [...points.map(([id, frame]) => ({ name: names.get(id) ?? '', frame })), ...marks.values()]
  if (markers.length) out.markers = markers
  if (points.some(([id]) => regions.has(id))) out.regions = points.filter(([id]) => regions.has(id)).length
}

// Ogg framing (RFC 3533), Vorbis I and Ogg Opus (RFC 7845). Map the
// comment packet over laced pages so large embedded images stay on disk.
async function ogg(read, size, out) {
  const parts = []
  let at = 0,
    serial,
    packet = 0,
    length = 0,
    opus,
    last
  while (packet < 2 && at < size) {
    const h = await read(at, 27)
    check(ascii(h, 0, 4) === 'OggS' && h[4] === 0)
    serial ??= le32(h, 14)
    check(le32(h, 14) === serial)
    const lace = await read(at + 27, h[26])
    at += 27 + lace.length
    let start = at
    for (const n of lace) {
      at += n
      check(at <= size)
      if (packet === 0 && n < 255) {
        const b = await read(start, Math.min(at - start, 19))
        opus = ascii(b, 0, 8) === 'OpusHead'
        if (out.all && b.length === 19) Object.assign(out, opus ? { rate: 48000, sides: b[9] } : { rate: le32(b, 12), sides: b[11] })
        if (opus && b.length === 19) out.lead = b[10] + b[11] * 256
        else check(!opus && ascii(b, 0, 7) === '\x01vorbis')
        start = at
      }
      if (packet === 1 && n < 255) {
        parts.push({ start, offset: length, end: length + at - start })
        length += at - start
        start = at
      }
      if (n < 255) packet++
    }
    // A page can end midway through a comment packet.
    if (packet === 1 && at > start) {
      parts.push({ start, offset: length, end: length + at - start })
      length += at - start
    }
    if (h[5] & 4) last = h
  }
  const readPacket = async (pos, n, end = length) => {
    check(pos + n <= end)
    const result = new Uint8Array(n)
    let copied = 0
    for (const part of parts) {
      if (pos >= part.end) continue
      const take = Math.min(n - copied, part.end - pos)
      result.set(await read(part.start + pos - part.offset, take), copied)
      pos += take
      copied += take
      if (copied === n) break
    }
    check(copied === n)
    return result
  }
  const magic = opus ? 'OpusTags' : '\x03vorbis'
  if (ascii(await readPacket(0, magic.length), 0, magic.length) === magic) {
    await comments(readPacket, magic.length, length, out)
  }
  if (!last && size > at) {
    const n = Math.min(65307, size - at)
    const tail = await read(size - n, n)
    for (let i = n - 27; i >= 0; i--) {
      if (tail[i] !== 79 || ascii(tail, i, 4) !== 'OggS' || tail[i + 4] || !(tail[i + 5] & 4)) continue
      if (le32(tail, i + 14) !== serial) continue
      const body = i + 27 + tail[i + 26]
      if (body > n || body + tail.subarray(i + 27, body).reduce((a, b) => a + b, 0) !== n) continue
      last = tail.subarray(i)
      break
    }
  }
  if (last) {
    const frames = le32(last, 6) + le32(last, 10) * 2 ** 32 - (out.lead || 0)
    if (Number.isSafeInteger(frames) && frames >= 0) out.frames = frames
  }
}

/**
 * Read hints without decoding audio. Fields already read survive a malformed or unavailable range. With `all` come also the `album`,
 * `year`, `track` of so many `tracks`, the `picture` as a Blob, `rate`, `sides` and `bits` of the sound, and of a WAV or AIFF file the
 * `loop` { start, end }, the other `loops`, the `markers` { name, frame }, how many of them are `regions` with an end, the root as `note`
 * and the `acid` chunk. `pictures` counts all of them, also those that cannot be read, and `chapters` says that there are some.
 * `cueSheet` says that a FLAC or Ogg file has one.
 */
export async function readTags(blob, { all = false, seconds = 0 } = {}) {
  const out = { all }
  try {
    const size = blob.size
    const read = reader(blob, all)
    const h = await read(0, 10)
    if (ascii(h, 0, 4) === 'fLaC') await flac(read, size, out)
    else if (ascii(h, 0, 4) === 'RIFF') await riff(read, blob, out, le32)
    else if (ascii(h, 0, 4) === 'FORM') await riff(read, blob, out, u32)
    else if (ascii(h, 0, 4) === 'caff' && h[4] === 0 && h[5] === 1) await caf(read, blob, out)
    else if (ascii(h, 0, 4) === 'OggS') await ogg(read, size, out)
    else if (['ftyp', 'moov', 'free', 'mdat'].includes(ascii(h, 4, 4))) await movie(read, size, out)
    else {
      if (size >= 128) {
        const v1 = await read(size - 128, 63)
        if (ascii(v1, 0, 3) === 'TAG') {
          put(out, 'title', ascii(v1, 3, 30))
          put(out, 'artist', ascii(v1, 33, 30))
        }
      }
      let at = 0
      if (ascii(h, 0, 3) === 'ID3') {
        at = 10 + syncSize(h, 6)
        await id3(read, h, Math.min(at, size), out)
        if (h[3] === 4 && h[5] & 16) at += 10
      }
      await mp3(read, at, size, out)
    }
  } catch {
    // Keep independently validated fields when the rest is truncated.
  }
  const { all: _, loopInfo, ...found } = out
  const tags = { ...factsFromName(blob?.name || ''), ...found }
  if (loopInfo?.oneShot) tags.oneShot = true
  else if (loopInfo) {
    const { beats, tonic, minor } = loopInfo
    const bpm = loopInfo.bpm || (seconds > 0 ? beats * 60 / seconds : 0)
    if (bpm >= 20 && bpm <= 400) {
      tags.loopBpm = tags.bpm = bpm
      if (tonic !== undefined && (minor !== undefined || tags.key?.tonic !== tonic)) tags.key = { tonic, minor }
    }
  }
  return tags
}
