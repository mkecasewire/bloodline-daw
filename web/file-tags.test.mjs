import assert from 'node:assert/strict'
import { test } from 'node:test'
import { movieDetails } from './encode.js'
import { id3, opusTags, wavTags } from './file-tags.js'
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
