// Title, artist, picture and the like, written the way each kind of file holds them. A detail is left out if it is not
// known. `tags`: { title, artist, album, year, track, tracks, bpm, key, picture: { data, width, height } }, the key
// written like "F#m" and the picture a JPEG.

const utf8 = (text) => new TextEncoder().encode(text)
const latin = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const big = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n)
const little = (n) => Uint8Array.of(n, n >>> 8, n >>> 16, n >>> 24)
const JPEG = 'image/jpeg'
const FRONT_COVER = 3

export function join(...parts) {
  const data = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    data.set(part, at)
    at += part.length
  }
  return data
}

const decimal = (bpm) => String(Math.round(bpm * 1000) / 1000)

/** An ID3v2.3 tag, which more programs read in a WAV file than any later version. */
function id3(tags) {
  const frame = (name, ...parts) => {
    const body = join(...parts)
    return join(latin(name), big(body.length), Uint8Array.of(0, 0), body)
  }
  const text = (name, value) => {
    if (!value) return []
    const words = Uint16Array.from(String(value), (c) => c.charCodeAt(0))
    return [frame(name, Uint8Array.of(1, 0xff, 0xfe), ...Array.from(words, (word) => Uint8Array.of(word, word >> 8)))]
  }
  const { picture } = tags
  const frames = join(
    ...text('TIT2', tags.title), ...text('TPE1', tags.artist), ...text('TALB', tags.album), ...text('TYER', tags.year),
    ...text('TRCK', tags.track && `${tags.track}/${tags.tracks}`), ...text('TBPM', tags.bpm && Math.round(tags.bpm)),
    ...text('TKEY', tags.key),
    ...(picture ? [frame('APIC', Uint8Array.of(0), latin(JPEG), Uint8Array.of(0, FRONT_COVER, 0), picture.data)] : []),
  )
  if (!frames.length) return null
  const n = frames.length
  return join(latin('ID3'), Uint8Array.of(3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127), frames)
}

/** The chunks that go behind the audio of a WAV file: INFO, which old programs read, and ID3, which holds everything. */
export function wavTags(tags) {
  const chunk = (name, data) => join(latin(name), little(data.length), data, new Uint8Array(data.length % 2))
  const tag = id3(tags)
  if (!tag) return new Uint8Array(0)
  const info = [['INAM', tags.title], ['IART', tags.artist], ['IPRD', tags.album], ['ICRD', tags.year]]
    .filter(([, value]) => value)
    .map(([name, value]) => chunk(name, utf8(`${value}\0`)))
  return join(...(info.length ? [chunk('LIST', join(latin('INFO'), ...info))] : []), chunk('id3 ', tag))
}

/** The chunks that go behind the audio of an AIFF file: the name, the author, and ID3 with everything. */
export function aiffTags(tags) {
  const chunk = (name, data) => join(latin(name), big(data.length), data, new Uint8Array(data.length % 2))
  const tag = id3(tags)
  if (!tag) return new Uint8Array(0)
  const texts = [['NAME', tags.title], ['AUTH', tags.artist]].filter(([, value]) => value).map(([name, value]) => chunk(name, utf8(value)))
  return join(...texts, chunk('ID3 ', tag))
}

const PITCHES = /^([A-G][#b]?)(m?)$/

/** Vorbis comments, as in FLAC and Ogg: the maker of the file, then NAME=value. */
function comments(tags, more = []) {
  const [, tonic, minor] = PITCHES.exec(tags.key ?? '') ?? []
  const list = [
    ['TITLE', tags.title], ['ARTIST', tags.artist], ['ALBUM', tags.album], ['DATE', tags.year],
    ['TRACKNUMBER', tags.track], ['TRACKTOTAL', tags.track && tags.tracks], ['BPM', tags.bpm && decimal(tags.bpm)],
    ['KEY', tonic && `${tonic} ${minor ? 'minor' : 'major'}`], ['INITIALKEY', tags.key], ...more,
  ].filter(([, value]) => value).map(([name, value]) => utf8(`${name}=${value}`))
  const maker = utf8('Bloodline')
  return join(little(maker.length), maker, little(list.length), ...list.flatMap((line) => [little(line.length), line]))
}

const flacPicture = ({ data, width, height }) =>
  join(big(FRONT_COVER), big(JPEG.length), latin(JPEG), big(0), big(width), big(height), big(24), big(0), big(data.length), data)

/** The metadata blocks that follow the stream information of a FLAC file, which must then not be marked as the last. */
export function flacTags(tags) {
  const blocks = [[4, comments(tags)], ...(tags.picture ? [[6, flacPicture(tags.picture)]] : [])]
  return join(...blocks.flatMap(([type, data], i) => [
    Uint8Array.of(type | (i === blocks.length - 1 ? 128 : 0), data.length >> 16, data.length >> 8, data.length), data,
  ]))
}

/** The comment packet of Ogg Opus. */
export function opusTags(tags) {
  const base64 = (data) => {
    let text = ''
    for (let i = 0; i < data.length; i += 0x3000) text += btoa(String.fromCharCode(...data.subarray(i, i + 0x3000)))
    return text
  }
  return join(utf8('OpusTags'), comments(tags, tags.picture ? [['METADATA_BLOCK_PICTURE', base64(flacPicture(tags.picture))]] : []))
}

/** The items of the `ilst` box of an M4A file. `box(type, ...parts)` builds a box. */
export function movieTags(tags, box) {
  const item = (name, kind, data) => box(name, box('data', big(kind), big(0), data))
  const text = (name, value) => (value ? [item(name, 1, utf8(String(value)))] : [])
  const pair = (a, b) => Uint8Array.of(0, 0, a >> 8, a, b >> 8, b, 0, 0)
  const bpm = Math.round(tags.bpm || 0)
  return [
    ...text('©nam', tags.title), ...text('©ART', tags.artist), ...text('©alb', tags.album), ...text('©day', tags.year),
    ...(tags.track ? [item('trkn', 0, pair(tags.track, tags.tracks))] : []),
    ...(bpm ? [item('tmpo', 21, Uint8Array.of(bpm >> 8, bpm))] : []),
    ...(tags.key ? [box('----', box('mean', big(0), utf8('com.apple.iTunes')), box('name', big(0), utf8('initialkey')), box('data', big(1), big(0), utf8(tags.key)))] : []),
    ...(tags.picture ? [item('covr', 13, tags.picture.data)] : []),
  ]
}
