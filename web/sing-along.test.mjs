import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFilm } from './film-export.js'
import { writeMovie } from './mp4.js'
import { movieOf, wordsAt, wrapWords } from './sing-along.js'

const words = [{ text: 'One', start_s: 1, end_s: 2 }, { text: 'Two', start_s: 3, end_s: 4 }]

test('each line is on the screen from its time until its end, with the next one below', () => {
  assert.deepEqual(wordsAt(words, 0), { now: '', next: 'One', title: true })
  assert.deepEqual(wordsAt(words, 1), { now: 'One', next: 'Two', title: false })
  assert.deepEqual(wordsAt(words, 2.5), { now: '', next: 'Two', title: false })
  assert.deepEqual(wordsAt(words, 4), { now: '', next: '', title: false })
  const timed = [{ ...words[0], words: [{ at: 0, from: 1 }, { at: 1, from: 1.5 }] }]
  assert.deepEqual(wordsAt(timed, 1.2).sung, [true, false, false])
})

test('a long line is broken between words', () => {
  assert.deepEqual(wrapWords('row row row your  boat', 8, (text) => text.length), ['row row', 'row your', 'boat'])
})

test('the pictures become a video that the video export can read', async () => {
  const pictures = Array.from({ length: 50 }, (_, i) => ({ data: new Uint8Array(4 + (i % 3)).fill(i), sync: i % 25 === 0, shown: i }))
  for (const config of [{ codec: 'avc1.4d001f', description: Uint8Array.of(1, 77, 0, 31) }, { codec: 'vp09.00.31.08' }]) {
    const { file, film } = movieOf(pictures, config, 50)
    const written = writeMovie({ head: new Uint8Array(Uint8Array.of(0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0)), type: 'video/mp4', tracks: [{ ...film.track, source: file }] })
    const read = await readFilm(written)
    assert.equal(read.seconds, 2)
    assert.equal(read.track.codec, config.codec.slice(0, 4))
    assert.deepEqual([...read.track.samples.sizes], pictures.map(({ data }) => data.length))
  }
})
