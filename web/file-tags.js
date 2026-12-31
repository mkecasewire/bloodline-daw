// Title, artist, picture and the like, written the way each kind of file holds them. A detail is left out if it is not
// known. `tags`: { title, artist, album, year, track, tracks, bpm, key, composer, lyricist, genre, language, copyright, isrc,
// explicit, lyrics, picture: { data, width, height } }, the key written like "F#m", the language as three letters, `explicit`
// "yes" or "no" and the picture a JPEG. The words go into MP3 and FLAC only.

import { chapterTime } from './chapters.js'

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

// Programs know this number from the iTunes store: 1 is explicit, 0 is not.
const advisory = ({ explicit }) => ({ yes: '1', no: '0' })[explicit]

/** ID3 wants the year first, and players put the sign before it by themselves. */
function copyrightLine({ copyright, year }) {
  const text = copyright?.replace(/^\s*(?:©|\(c\)|copyright\b)\s*/i, '')
  return text && year && !/^\d{4} /.test(text) ? `${year} ${text}` : text
}

const decimal = (bpm) => String(Math.round(bpm * 1000) / 1000)

/** An ID3v2.3 tag, which more programs read in a WAV file than any later version. */
export function id3(tags) {
  const frame = (name, ...parts) => {
    const body = join(...parts)
    return join(latin(name), big(body.length), Uint8Array.of(0, 0), body)
  }
  const wide = (value) => {
    const data = new Uint8Array(2 + 2 * value.length)
    data.set([0xff, 0xfe])
    // Both UTF-16 words of a character outside the basic plane are needed.
    for (let i = 0; i < value.length; i++) data.set([value.charCodeAt(i) & 255, value.charCodeAt(i) >> 8], 2 + 2 * i)
    return data
  }
  const text = (name, value) => (value ? [frame(name, Uint8Array.of(1), wide(String(value)))] : [])
  const { picture, chapters = [] } = tags
  const ids = chapters.map((_, i) => latin('ch' + i + '\0'))
  // The count of children fits in one byte. Group longer lists under an ordered top-level table.
  const table = (id, children, top) => frame('CTOC', id, Uint8Array.of(top ? 3 : 1, children.length), ...children)
  const toc = []
  if (ids.length) {
    const groups = []
    if (ids.length > 255) {
      for (let i = 0; i < ids.length; i += 255) {
        const id = latin('part' + i + '\0')
        groups.push(id)
        toc.push(table(id, ids.slice(i, i + 255), false))
      }
    }
    toc.unshift(table(latin('toc\0'), groups.length ? groups : ids, true))
  }
  const frames = join(
    ...text('TIT2', tags.title), ...text('TPE1', tags.artist), ...text('TALB', tags.album), ...text('TYER', tags.year),
    ...text('TRCK', tags.track && tags.tracks ? `${tags.track}/${tags.tracks}` : tags.track || tags.episode), ...text('TBPM', tags.bpm && Math.round(tags.bpm)),
    ...text('TKEY', tags.key), ...text('TCOM', tags.composer), ...text('TEXT', tags.lyricist), ...text('TCON', tags.genre),
    ...text('TLAN', tags.language), ...text('TCOP', copyrightLine(tags)), ...text('TSRC', tags.isrc),
    ...(advisory(tags) ? [frame('TXXX', Uint8Array.of(1), wide('ITUNESADVISORY'), Uint8Array.of(0, 0), wide(advisory(tags)))] : []),
    ...(tags.lyrics ? [frame('USLT', Uint8Array.of(1), latin(tags.language || 'und'), wide(''), Uint8Array.of(0, 0), wide(tags.lyrics))] : []),
    ...toc,
    ...chapters.map(({ start_s, end_s, name }, i) => frame('CHAP', ids[i],
      big(Math.round(start_s * 1000)), big(Math.round(end_s * 1000)), big(0xffffffff), big(0xffffffff),
      ...text('TIT2', name))),
    ...(picture ? [frame('APIC', Uint8Array.of(0), latin(JPEG), Uint8Array.of(0, FRONT_COVER, 0), picture.data)] : []),
  )
  if (!frames.length) return null
  const n = frames.length
  return join(latin('ID3'), Uint8Array.of(3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127), frames)
}

/** The `axml` chunk with an ISRC, as EBU Tech 3352 has it. Neither `bext` nor INFO has a place for one: ISRC there means a source. */
const isrcXml = (isrc) => utf8('<?xml version="1.0" encoding="UTF-8"?><ebuCoreMain xmlns="urn:ebu:metadata-schema:ebuCore_2012" xmlns:dc="http://purl.org/dc/elements/1.1/">'
  + '<coreMetadata><identifier typeLabel="GUID" typeDefinition="Globally Unique Identifier" formatLabel="ISRC" formatDefinition="International Standard Recording Code">'
  + `<dc:identifier>ISRC:${isrc}</dc:identifier></identifier></coreMetadata></ebuCoreMain>`)

/** The chunks that go behind the audio of a WAV file: INFO, which old programs read, the ISRC, and ID3, which holds everything. */
export function wavTags(tags) {
  const chunk = (name, data) => join(latin(name), little(data.length), data, new Uint8Array(data.length % 2))
  const tag = id3({ ...tags, lyrics: '' })
  if (!tag) return new Uint8Array(0)
  const info = [['INAM', tags.title], ['IART', tags.artist], ['IPRD', tags.album], ['ICRD', tags.year],
    ['ITRK', tags.track], ['IMUS', tags.composer], ['IWRI', tags.lyricist], ['IGNR', tags.genre], ['ILNG', tags.language], ['ICOP', tags.copyright]]
    .filter(([, value]) => value)
    .map(([name, value]) => chunk(name, utf8(`${value}\0`)))
  return join(...(info.length ? [chunk('LIST', join(latin('INFO'), ...info))] : []),
    ...(tags.isrc ? [chunk('axml', isrcXml(tags.isrc))] : []), chunk('id3 ', tag))
}

/** The chunks that go behind the audio of an AIFF file: the name, the author, and ID3 with everything. */
export function aiffTags(tags) {
  const chunk = (name, data) => join(latin(name), big(data.length), data, new Uint8Array(data.length % 2))
  const tag = id3({ ...tags, lyrics: '' })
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
    ['TRACKNUMBER', tags.track || tags.episode], ['TRACKTOTAL', tags.track && tags.tracks], ['BPM', tags.bpm && decimal(tags.bpm)],
    ['KEY', tonic && `${tonic} ${minor ? 'minor' : 'major'}`], ['INITIALKEY', tags.key], ['COMPOSER', tags.composer],
    ['LYRICIST', tags.lyricist], ['GENRE', tags.genre], ['LANGUAGE', tags.language], ['COPYRIGHT', tags.copyright], ['ISRC', tags.isrc],
    ['ITUNESADVISORY', advisory(tags)], ...more,
    ...(tags.chapters ?? []).flatMap(({ start_s, name }, i) => {
      const key = 'CHAPTER' + String(i + 1).padStart(3, '0')
      return [[key, chapterTime(start_s)], [key + 'NAME', name]]
    }),
  ].filter(([, value]) => value).map(([name, value]) => utf8(`${name}=${value}`))
  const maker = utf8('Bloodline')
  return join(little(maker.length), maker, little(list.length), ...list.flatMap((line) => [little(line.length), line]))
}

const flacPicture = ({ data, width, height }) =>
  join(big(FRONT_COVER), big(JPEG.length), latin(JPEG), big(0), big(width), big(height), big(24), big(0), big(data.length), data)

/** The metadata blocks that follow the stream information of a FLAC file, which must then not be marked as the last. */
export function flacTags(tags) {
  const blocks = [[4, comments(tags, [['LYRICS', tags.lyrics]])], ...(tags.picture ? [[6, flacPicture(tags.picture)]] : [])]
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
  const named = (name, value) => (value ? [box('----', box('mean', big(0), utf8('com.apple.iTunes')), box('name', big(0), utf8(name)), box('data', big(1), big(0), utf8(value)))] : [])
  return [
    ...text('©nam', tags.title), ...text('©ART', tags.artist), ...text('©alb', tags.album), ...text('©day', tags.year), ...text('©wrt', tags.composer),
    ...(tags.track || tags.episode ? [item('trkn', 0, pair(tags.track || tags.episode, tags.tracks))] : []),
    ...(bpm ? [item('tmpo', 21, Uint8Array.of(bpm >> 8, bpm))] : []),
    ...named('initialkey', tags.key), ...text('©gen', tags.genre), ...text('cprt', tags.copyright),
    ...(advisory(tags) ? [item('rtng', 21, Uint8Array.of(advisory(tags)))] : []),
    ...named('LYRICIST', tags.lyricist), ...named('LANGUAGE', tags.language), ...named('ISRC', tags.isrc),
    ...(tags.picture ? [item('covr', 13, tags.picture.data)] : []),
  ]
}

/** Nero chpl version 1 stores at most 255 chapters, with times in 100 ns units. */
export function movieChapters({ chapters }, box) {
  if (!chapters?.length) return []
  const items = chapters.slice(0, 255).map(({ start_s, name }) => {
    const time = Math.round(start_s * 1e7)
    // A project name uses at most 200 UTF-8 bytes.
    const bytes = utf8(name)
    return join(big(Math.floor(time / 2 ** 32)), big(time), Uint8Array.of(bytes.length), bytes)
  })
  return [box('chpl', big(1 << 24), big(0), Uint8Array.of(items.length), ...items)]
}
