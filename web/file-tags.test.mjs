import assert from 'node:assert/strict'
import { test } from 'node:test'
import { movieDetails } from './encode.js'
import { aiffTags, flacTags, id3, opusTags, wavTags } from './file-tags.js'
import { versionSettings } from './song-versions.js'
import { tagsOf } from './wav.js'

const parts = [
  { name: 'Hello', start_s: 0, end_s: 513.125 },
  { name: 'Zoë 🎤', start_s: 513.125, end_s: 560 },
]
const tags = tagsOf({ title: 'Show', artist: 'A', episode: 2, parts })

function frames(data) {
  const list = []
  for (let at = 10; at < data.length;) {
    const end = at + 10 + data.readUInt32BE(at + 4)
    list.push([data.toString('ascii', at, at + 4), data.subarray(at + 10, end)])
    at = end
  }
  return list
}

test('ID3 chapters, ordered table of contents and episode number', () => {
  const list = frames(Buffer.from(id3(tags)))
  const byId = Object.fromEntries(list)
  assert.equal(byId.TRCK.toString('utf16le', 3), '2')
  assert.equal(byId.CTOC.toString('ascii'), 'toc\0\x03\x02ch0\0ch1\0')
  assert.deepEqual(list.filter(([name]) => name === 'CHAP').map(([, b], i) => {
    assert.equal(b.toString('ascii', 0, 4), 'ch' + i + '\0')
    assert.equal(b.toString('ascii', 20, 24), 'TIT2')
    return { start_s: b.readUInt32BE(4) / 1000, end_s: b.readUInt32BE(8) / 1000, name: b.toString('utf16le', 33) }
  }), parts)
})

test('Ogg comment lengths and M4A chpl timestamps include every chapter', () => {
  const b = Buffer.from(opusTags(tags))
  let at = 12 + b.readUInt32LE(8)
  const count = b.readUInt32LE(at)
  at += 4
  const lines = []
  for (let i = 0; i < count; i++) {
    const end = at + 4 + b.readUInt32LE(at)
    lines.push(b.toString('utf8', at + 4, end))
    at = end
  }
  assert.deepEqual(lines.slice(-4), ['CHAPTER001=00:00:00.000', 'CHAPTER001NAME=Hello',
    'CHAPTER002=00:08:33.125', 'CHAPTER002NAME=Zoë 🎤'])
  const data = Buffer.from(movieDetails(tags))
  at = data.indexOf('chpl') + 12
  assert.equal(data[at++], parts.length)
  for (const { name, start_s } of parts) {
    assert.equal(Number(data.readBigUInt64BE(at)) / 1e7, start_s)
    const end = at + 9 + data[at + 8]
    assert.equal(data.toString('utf8', at + 9, end), name)
    at = end
  }
})

test('empty chapter lists add no bytes, and a loop has no chapters', () => {
  for (const write of [wavTags, opusTags, movieDetails]) {
    const plain = { title: 'Only the title' }
    assert.deepEqual(write({ ...plain, chapters: [] }), write(plain))
  }
  assert.equal(tagsOf({ range: 'loop', parts }).chapters, undefined)
})

// Everything a song can say, in letters that need one, two, three and four bytes. The names and the code are made up.
const said = {
  title: 'Nacht 月光 🎹', artist: 'Zoë', album: 'Première', number: 3, composer: 'Øyvind Анна', lyricist: 'علي', year: '2026', genre: 'Ελληνικά',
  language: 'deu', copyright: '© Zoë', isrc: 'QZA1B2600042', explicit: 'yes', lyrics: 'Paper boats\n雨の歌 🌧\n\nالقمر',
}
const song = tagsOf(said)

/** The texts of an ID3v2.3 tag by the names of their frames. */
function id3Texts(data) {
  const wide = (b) => {
    assert.equal(b.readUInt16LE(0), 0xfeff)
    return b.toString('utf16le', 2)
  }
  return Object.fromEntries(frames(data).map(([name, b]) => {
    assert.equal(b[0], 1)
    if (name !== 'TXXX' && name !== 'USLT') return [name, wide(b.subarray(1))]
    const from = name === 'USLT' ? 4 : 1
    let end = from
    while (b.readUInt16LE(end)) end += 2
    return [name, [b.toString('latin1', 1, from), wide(b.subarray(from, end)), wide(b.subarray(end + 2))]]
  }))
}

const id3Said = {
  TIT2: said.title, TPE1: 'Zoë', TALB: 'Première', TYER: '2026', TRCK: '3', TCOM: said.composer, TEXT: said.lyricist, TCON: said.genre,
  TLAN: 'deu', TCOP: '2026 Zoë', TSRC: said.isrc, TXXX: ['', 'ITUNESADVISORY', '1'],
}

/** The chunks of a list, by name. */
function chunks(b, little) {
  const found = {}
  for (let at = 0; at < b.length;) {
    const size = little ? b.readUInt32LE(at + 4) : b.readUInt32BE(at + 4)
    found[b.toString('latin1', at, at + 4)] = b.subarray(at + 8, at + 8 + size)
    at += 8 + size + size % 2
  }
  return found
}

/** Vorbis comments as an object. */
function commentsOf(b) {
  let at = 4 + b.readUInt32LE(0)
  const count = b.readUInt32LE(at)
  at += 4
  const lines = Array.from({ length: count }, () => {
    const end = at + 4 + b.readUInt32LE(at)
    const line = b.toString('utf8', at + 4, end)
    at = end
    return [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]
  })
  assert.equal(at, b.length)
  return Object.fromEntries(lines)
}

const vorbisSaid = {
  TITLE: said.title, ARTIST: 'Zoë', ALBUM: 'Première', DATE: '2026', TRACKNUMBER: '3', COMPOSER: said.composer, LYRICIST: said.lyricist,
  GENRE: said.genre, LANGUAGE: 'deu', COPYRIGHT: '© Zoë', ISRC: said.isrc, ITUNESADVISORY: '1',
}

test('an MP3 holds every detail and the words of the song', () => {
  assert.deepEqual(id3Texts(Buffer.from(id3(song))), { ...id3Said, USLT: ['deu', '', said.lyrics] })
  assert.equal(id3Texts(Buffer.from(id3({ copyright: '2025 A', year: '2026' }))).TCOP, '2025 A')
  assert.deepEqual(id3Texts(Buffer.from(id3({ lyrics: 'La', explicit: 'no' }))), { TXXX: ['', 'ITUNESADVISORY', '0'], USLT: ['und', '', 'La'] })
})

test('FLAC holds every detail and the words, and Ogg Opus all but the words', () => {
  const flac = Buffer.from(flacTags(song))
  assert.deepEqual([flac[0], flac.readUIntBE(1, 3)], [0x84, flac.length - 4])
  assert.deepEqual(commentsOf(flac.subarray(4)), { ...vorbisSaid, LYRICS: said.lyrics })
  assert.deepEqual(commentsOf(Buffer.from(opusTags(song)).subarray(8)), vorbisSaid)
})

test('WAV and AIFF hold every detail but the words', () => {
  const { LIST, axml, 'id3 ': tag, ...rest } = chunks(Buffer.from(wavTags(song)), true)
  assert.deepEqual(rest, {})
  assert.equal(LIST.toString('latin1', 0, 4), 'INFO')
  const info = Object.fromEntries(Object.entries(chunks(LIST.subarray(4), true)).map(([name, b]) => [name, b.toString('utf8', 0, b.length - 1)]))
  assert.deepEqual(info, {
    INAM: said.title, IART: 'Zoë', IPRD: 'Première', ICRD: '2026', ITRK: '3', IMUS: said.composer, IWRI: said.lyricist, IGNR: said.genre, ILNG: 'deu', ICOP: '© Zoë',
  })
  assert.match(axml.toString(), /formatLabel="ISRC".*<dc:identifier>ISRC:QZA1B2600042<\/dc:identifier>/)
  assert.deepEqual(id3Texts(tag), id3Said)
  assert.deepEqual(id3Texts(chunks(Buffer.from(aiffTags(song)), false)['ID3 ']), id3Said)
})

test('M4A holds every detail but the words', () => {
  const data = Buffer.from(movieDetails(song))
  const value = (name, from = 0) => {
    const at = data.indexOf('data', data.indexOf(Buffer.from(name, 'latin1'), from))
    return data.subarray(at + 12, at - 4 + data.readUInt32BE(at - 4))
  }
  for (const [name, text] of [['©wrt', said.composer], ['©gen', said.genre], ['cprt', '© Zoë'], ['LYRICIST', said.lyricist], ['LANGUAGE', 'deu'], ['ISRC', said.isrc]]) {
    assert.equal(value(name).toString(), text, name)
  }
  assert.deepEqual([...value('rtng')], [1])
  assert.equal(value('trkn').readUInt16BE(2), 3)
  assert.ok(!data.includes('Paper boats'))
})

test('the ISRC and the words stay out of a part, a loop, a video and another version', () => {
  const settings = { ...said, name: 'Song' }
  const loop = tagsOf({ ...settings, range: 'loop' })
  const part = tagsOf(settings, null, { name: 'Verse', bpm: 0 }, 2, 5)
  const other = tagsOf(versionSettings(settings, 'Song', { name: 'Instrumental', start_s: 0, end_s: 0, film: '' }, { peak: 0, frames: 0 }))
  for (const tags of [loop, part, other, tagsOf({ ...settings, film: 'aac' })]) {
    assert.ok(!tags.isrc && !tags.lyrics)
    assert.equal(tags.composer, said.composer)
  }
  assert.deepEqual([part.track, part.tracks, loop.track, other.explicit], [2, 5, 3, ''])
  const complete = tagsOf(versionSettings(settings, 'Song', { name: 'Complete', start_s: 0, end_s: 0, film: '' }, { peak: 0, frames: 0 }))
  assert.equal(complete.isrc, said.isrc)
})
